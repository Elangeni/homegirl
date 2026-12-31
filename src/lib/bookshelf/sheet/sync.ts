/**
 * Brings the owner's Google Sheet into The Bookshelf: once a day, and when they press Sync
 * now. One way: the sheet is only read. Takes the owner's client, so row-level security
 * applies. Running it again changes nothing, and nothing is ever deleted.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { check, loadBook, loadShelf, readAll } from "../data";
import { findDuplicates, matchKey, type Reading } from "../model";
import { bad, bookPayload, createBook, manualFields, ok, parse, refused, saveReading, setTbr, type BookInput, type Result } from "../write";
import { SheetError, accountFromEnv, readSpreadsheet, type Spreadsheet } from "./google";
import { SettingsSchema, findReading, keptMessage, mergeBook, mergeReading, newRowKey, pagesToSync, pairRows, readPage, valuesOf, type Base, type CurrentBook, type Link, type SheetRow, type SheetSettings } from "./merge";

export type RowNote = { page: string; row: number; title: string; message: string };
export type SyncReport = {
  added: number;
  updated: number;
  unchanged: number;
  /** Rows and pages that couldn't be brought over. */
  attention: RowNote[];
  /** Rows where something the owner did in The Bookshelf was left as it is. */
  kept: RowNote[];
  /** Rows not in the sheet any more; their books stay. */
  gone: number;
  /** Rows still to do when time ran out. */
  remaining: number;
  error: string | null;
};
export type SheetSync = {
  spreadsheetId: string;
  title: string;
  tabId: number;
  tabName: string;
  settings: SheetSettings;
  lastRunAt: string | null;
  lastStatus: "done" | "partial" | "failed" | null;
  lastReport: SyncReport | null;
};

const MAX_NOTES = 200;
const RUN_LIMIT_MS = 10 * 60_000;
const empty = (): SyncReport => ({ added: 0, updated: 0, unchanged: 0, attention: [], kept: [], gone: 0, remaining: 0, error: null });

export async function loadSheetSync(supabase: SupabaseClient): Promise<SheetSync | null> {
  const { data, error } = await supabase.from("book_sheets").select("spreadsheet_id, title, tab_id, tab_name, settings, last_run_at, last_status, last_report").maybeSingle();
  check("read your sheet settings", error);
  if (!data) return null;
  return {
    spreadsheetId: data.spreadsheet_id,
    title: data.title,
    tabId: Number(data.tab_id),
    tabName: data.tab_name,
    settings: data.settings as SheetSettings,
    lastRunAt: data.last_run_at,
    lastStatus: data.last_status,
    lastReport: data.last_report as SyncReport | null,
  };
}

const ConnectSchema = z.object({
  spreadsheetId: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/),
  title: z.string().max(500),
  tabId: z.number().int().min(0),
  tabName: z.string().min(1).max(500),
  settings: SettingsSchema,
});
export type SheetChoice = z.input<typeof ConnectSchema>;

export async function saveSheetSync(supabase: SupabaseClient, ownerId: string, raw: unknown): Promise<Result> {
  const input = parse(ConnectSchema, raw);
  if (!input.ok) return input;
  const { spreadsheetId, title, tabId, tabName, settings } = input.value;
  const { error } = await supabase.from("book_sheets").upsert({ owner_id: ownerId, spreadsheet_id: spreadsheetId, title, tab_id: tabId, tab_name: tabName, settings }, { onConflict: "owner_id" });
  return refused(error) ?? ok(undefined);
}

/** Stops syncing. Books stay, and so does the record of which row is which, in case it's started again. */
export async function stopSheetSync(supabase: SupabaseClient, ownerId: string): Promise<Result> {
  const { error } = await supabase.from("book_sheets").delete().eq("owner_id", ownerId);
  return refused(error) ?? ok(undefined);
}

type Reader = (spreadsheetId: string, wanted: (tab: { tabId: number; name: string }) => boolean) => Promise<Spreadsheet>;
const fromGoogle: Reader = (spreadsheetId, wanted) => {
  const account = accountFromEnv();
  if (!account) throw new SheetError("Homegirl’s Google key isn’t set up yet. See “Syncing your Google Sheet” in docs/setup.md.");
  return readSpreadsheet(account, spreadsheetId, wanted);
};

/** One run. "partial" means time ran out with rows left; running again carries on. Null when no sheet is set up. */
export async function syncSheet(supabase: SupabaseClient, ownerId: string, { budgetMs, read = fromGoogle }: { budgetMs: number; read?: Reader }): Promise<Result<{ status: "done" | "partial"; report: SyncReport } | null>> {
  const deadline = Date.now() + budgetMs;
  const sheet = await loadSheetSync(supabase);
  if (!sheet) return ok(null);

  const started = new Date().toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from("book_sheets")
    .update({ running_since: started })
    .eq("owner_id", ownerId)
    .or(`running_since.is.null,running_since.lt.${new Date(Date.now() - RUN_LIMIT_MS).toISOString()}`)
    .select("owner_id");
  check("start the sync", claimError);
  if (!claimed?.length) return bad("Your sheet is already syncing. Give it a minute.");

  const finish = async (status: "done" | "partial" | "failed", report: SyncReport) => {
    const { error } = await supabase.from("book_sheets").update({ running_since: null, last_run_at: new Date().toISOString(), last_status: status, last_report: report }).eq("owner_id", ownerId);
    check("record the sync", error);
  };
  try {
    const settings = SettingsSchema.parse(sheet.settings);
    const spreadsheet = await read(sheet.spreadsheetId, pagesToSync({ tabId: sheet.tabId, name: sheet.tabName }));
    const report = await bringOver(supabase, ownerId, spreadsheet, settings, deadline);
    report.attention = report.attention.slice(0, MAX_NOTES);
    report.kept = report.kept.slice(0, MAX_NOTES);
    const status = report.remaining ? "partial" : "done";
    await finish(status, report);
    return ok({ status, report });
  } catch (error) {
    const message = error instanceof SheetError ? error.message : "Something went wrong while syncing. What came over so far is safe, and it will try again.";
    if (!(error instanceof SheetError)) console.error("Sheet sync:", error instanceof Error ? error.message : error);
    await finish("failed", { ...empty(), error: message });
    return bad(message);
  }
}

/** The same row always makes the same id, so a run cut short never leaves a copy behind. */
function idFor(...parts: string[]): string {
  const h = createHash("sha256").update(parts.join("\n")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function bringOver(supabase: SupabaseClient, ownerId: string, spreadsheet: Spreadsheet, settings: SheetSettings, deadline: number): Promise<SyncReport> {
  const report = empty();
  const sheetId = spreadsheet.spreadsheetId;

  // 1. What the sheet says.
  const rows: { row: SheetRow; values: Base }[] = [];
  const unclear = new Set<string>();
  let pagesRead = 0;
  for (const tab of spreadsheet.tabs) {
    const page = readPage(tab, settings);
    if (!page.ok) {
      report.attention.push({ page: tab.name, row: 0, title: "", message: page.error });
      continue;
    }
    pagesRead++;
    for (const row of page.rows) {
      const note = (message: string) => {
        report.attention.push({ page: row.page, row: row.row, title: row.title, message });
        unclear.add(matchKey(row.title, row.author));
      };
      if (row.action === "error") note(row.notes.join(" "));
      else if (row.action === "skip") note("The same book and dates appear earlier on this page, so this copy was skipped.");
      else {
        const values = valuesOf(row, settings);
        if (values.ok) rows.push({ row, values: values.value });
        else note(values.error);
      }
    }
  }
  if (!pagesRead) throw new SheetError(report.attention[0]?.message ?? "There was nothing to read in your sheet.");

  // 2. What's on the shelf, and what each row became before.
  const [shelf, extras, stored] = await Promise.all([
    loadShelf(supabase, { words: true }),
    readAll<{ id: string; description: string | null; manual_fields: string[] }>("your books", (from, to) => supabase.from("books").select("id, description, manual_fields").order("id").range(from, to)),
    readAll<Record<string, unknown>>("earlier syncs", (from, to) =>
      supabase.from("book_sheet_rows").select("row_key, page, row_number, book_id, reading_id, base, raw, message").eq("spreadsheet_id", sheetId).order("row_key").range(from, to),
    ),
  ]);
  const more = new Map(extras.map((e) => [e.id, e]));
  const books = new Map<string, CurrentBook>(shelf.map((b) => [b.id, { ...b, description: more.get(b.id)?.description ?? null, manualFields: more.get(b.id)?.manual_fields ?? [] }]));
  const links = stored.map((l) => ({ rowKey: l.row_key, page: l.page, rowNumber: l.row_number, bookId: l.book_id, readingId: l.reading_id, base: l.base, raw: l.raw, message: l.message }) as Link);
  const pairs = pairRows(rows, links, settings);
  const taken = new Set(links.map((l) => l.rowKey));
  const claimed = new Set(links.flatMap((l) => (l.readingId ? [l.readingId] : [])));
  const paired = new Set(pairs.values());
  report.gone = links.filter((l) => !paired.has(l) && !unclear.has(matchKey(l.base.book.title ?? "", l.base.book.authors?.[0]))).length;

  const record = (l: Link) => ({
    owner_id: ownerId, spreadsheet_id: sheetId, row_key: l.rowKey, page: l.page, row_number: l.rowNumber,
    book_id: l.bookId, reading_id: l.readingId, base: l.base, raw: l.raw, message: l.message,
  });
  const saveLinks = async (list: Link[]) => {
    for (let i = 0; i < list.length; i += 200) {
      const { error } = await supabase.from("book_sheet_rows").upsert(list.slice(i, i + 200).map(record), { onConflict: "owner_id,spreadsheet_id,row_key" });
      check("remember which row is which", error);
    }
  };
  const reload = async (id: string) => {
    const b = await loadBook(supabase, id);
    if (b) books.set(id, b);
    else books.delete(id);
  };
  const timesListed = new Map<string, number>();
  for (const { row } of rows) {
    const key = matchKey(row.title, row.author.split(", ")[0]);
    timesListed.set(key, (timesListed.get(key) ?? 0) + 1);
  }

  // 3. Row by row. Links that only moved are saved together at the end.
  const quiet: Link[] = [];
  for (const [i, { row, values }] of rows.entries()) {
    if (Date.now() > deadline) {
      report.remaining = rows.length - i;
      break;
    }
    const before = pairs.get(row) ?? null;
    const at = { page: row.page, row: row.row, title: row.title };
    const result = await oneRow(row, values, before);
    if (!result.ok) {
      report.attention.push({ ...at, message: result.error });
      continue;
    }
    const { link, wrote, note } = result.value;
    report[wrote ?? "unchanged"]++;
    if (link.message) report.kept.push({ ...at, message: link.message });
    if (note) report.attention.push({ ...at, message: note });
    if (wrote) await saveLinks([link]);
    else if (!before || JSON.stringify(record(before)) !== JSON.stringify(record(link))) quiet.push(link);
  }
  await saveLinks(quiet);
  return report;

  async function oneRow(row: SheetRow, values: Base, before: Link | null): Promise<Result<{ link: Link; wrote: "added" | "updated" | null; note?: string }>> {
    const key = before?.rowKey ?? newRowKey(values.book, taken);
    taken.add(key);
    // A field the sheet didn't give this time keeps what it last gave.
    const base: Base = {
      book: { ...before?.base.book, ...values.book },
      reading: values.reading ? { ...before?.base.reading, ...values.reading } : (before?.base.reading ?? null),
      tbr: values.tbr,
    };
    const link: Link = { rowKey: key, page: row.page, rowNumber: row.row, bookId: before?.bookId ?? null, readingId: before?.readingId ?? null, base, raw: row.raw, message: before?.message ?? null };
    const removed = (what: string) => ok({ link: { ...link, message: `You removed this ${what} here, so it stays out.` }, wrote: null });
    if (before && !before.bookId) return removed("book");

    let wrote: "added" | "updated" | null = null;
    const kept: string[] = [];

    // The book.
    let book = before?.bookId ? books.get(before.bookId) : findDuplicates({ title: row.title, author: row.book?.authors?.[0], isbn: values.book.isbn }, [...books.values()])[0];
    if (!book) {
      const made = await createBook(supabase, idFor(ownerId, sheetId, key, "book"), row.book);
      if (!made.ok) return made;
      await reload(made.value);
      book = books.get(made.value);
      if (!book) return bad("This book couldn’t be read back. It will be tried again.");
      wrote = "added";
    } else {
      const merged = mergeBook(book, values.book, before?.base.book ?? null);
      kept.push(...merged.kept);
      if (Object.keys(merged.patch).length) {
        const patch: Partial<BookInput> = { ...merged.patch };
        // The two together make the book's matching key.
        if (patch.title !== undefined || patch.authors !== undefined) Object.assign(patch, { title: patch.title ?? book.title, authors: patch.authors ?? book.authors });
        const manual = [...new Set([...book.manualFields, ...manualFields(merged.patch, {}), ...Object.keys(merged.patch).filter((f) => f !== "moods")])];
        const { error } = await supabase.rpc("shelf_save_book", { p: { id: book.id, ...bookPayload(patch), manual_fields: manual } });
        const stop = refused(error);
        if (stop) return stop;
        await reload(book.id);
        book = books.get(book.id) ?? book;
        wrote = "updated";
      }
    }
    link.bookId = book.id;

    // Wanting to read it. Only a change in the sheet counts, so taking it off the list here sticks.
    const wanted = before?.base.tbr ?? false;
    if (values.tbr !== wanted && !values.reading) {
      const should = values.tbr ? book.tbr === null && (before !== null || !book.readings.length) : book.tbr !== null;
      if (should) {
        const saved = await setTbr(supabase, book.id, values.tbr);
        if (!saved.ok) return saved;
        await reload(book.id);
        wrote ??= "updated";
      }
    }

    // The reading.
    let note: string | undefined;
    if (!values.reading) {
      if (before?.readingId) note = "Your sheet no longer says this was read. The reading here was left as it is; remove it from the book’s page if it was a mistake.";
    } else if (before?.base.reading && !before.readingId) {
      return ok({ link: { ...link, message: "You removed this reading here, so it stays out." }, wrote });
    } else {
      let reading: Reading | null = before?.readingId ? (book.readings.find((r) => r.id === before.readingId) ?? null) : null;
      if (!reading) {
        const free = book.readings.filter((r) => !claimed.has(r.id));
        reading = findReading(free, values.reading, timesListed.get(matchKey(row.title, row.author.split(", ")[0])) === 1);
      }
      if (reading) {
        const merged = mergeReading(reading, values.reading, before?.base.reading ?? null);
        kept.push(...merged.kept);
        if (Object.keys(merged.patch).length) {
          const saved = await saveReading(supabase, book.id, reading.id, merged.patch);
          if (!saved.ok) return saved;
          await reload(book.id);
          wrote ??= "updated";
        }
        link.readingId = reading.id;
      } else {
        const saved = await saveReading(supabase, book.id, idFor(ownerId, sheetId, key, "reading"), row.reading);
        if (!saved.ok) return saved;
        await reload(book.id);
        link.readingId = saved.value;
        wrote = "added";
      }
      claimed.add(link.readingId);
    }

    // What was kept is remembered until the row next changes something.
    if (kept.length) link.message = keptMessage(kept);
    else if (wrote) link.message = null;
    return ok({ link, wrote, note });
  }
}
