/**
 * The rules of the sheet sync, with no database: which row is which reading, and which
 * side wins. The sheet is where the owner writes, so a change there is brought over,
 * unless that same detail was changed by hand in The Bookshelf. Then the hand edit stays.
 */
import { z } from "zod";
import { columnNames, planImport, type ImportOptions, type PlannedRow, type Target } from "../import/plan";
import { dateSpan, isYear, matchKey, nameKey, type Reading, type ShelfBook } from "../model";
import { BookSchema, PROTECTED, ReadingSchema, parse, type BookInput, type ReadingInput } from "../write";
import type { Tab } from "./google";

const rowStatus = z.enum(["finished", "reading", "paused", "dnf", "want", "shelf"]);
export const SettingsSchema = z.object({
  /** Counted from 1, as spreadsheets do. */
  headerRow: z.number().int().min(1).max(20_000),
  /** Column name → what it is. By name, so moving columns around changes nothing. */
  columns: z.record(z.string().max(500), z.string().max(30)).refine((c) => Object.values(c).filter((t) => t === "title").length === 1, "Say which column is the title."),
  ratingScale: z.union([z.literal(5), z.literal(10), z.literal(100)]),
  dateOrder: z.enum(["mdy", "dmy"]),
  defaultStatus: rowStatus,
  statusWords: z.record(z.string().max(500), rowStatus),
  keepRepeats: z.boolean(),
});
export type SheetSettings = z.infer<typeof SettingsSchema>;

/** Set up from a page named for a year, the sync covers every year, including ones added later. */
export const pagesToSync = (chosen: { tabId: number; name: string }) => (tab: { tabId: number; name: string }) =>
  isYear(chosen.name) ? isYear(tab.name) : tab.tabId === chosen.tabId;

export type SheetRow = PlannedRow & { page: string };

/** Reads one page. A missing column stops it: it must never look like every cell was cleared. */
export function readPage(tab: Tab, settings: SheetSettings): { ok: true; rows: SheetRow[] } | { ok: false; error: string } {
  if (!tab.rows.some((r) => r.some((c) => c.trim()))) return { ok: true, rows: [] };
  const width = Math.max(...tab.rows.map((r) => r.length));
  const wanted = Object.entries(settings.columns).filter(([, t]) => t !== "ignore").map(([name]) => name);
  const missing = (at: number) => {
    const names = columnNames(tab.rows[at] ?? [], width);
    return wanted.filter((w) => !names.includes(w));
  };
  let at = settings.headerRow - 1;
  // A line added above the column names moves them down; look for them nearby.
  if (missing(at).length) at = tab.rows.slice(0, 25).findIndex((_, i) => !missing(i).length);
  if (at < 0) {
    const gone = missing(settings.headerRow - 1);
    return { ok: false, error: `The page “${tab.name}” has no column called ${gone.map((g) => `“${g}”`).join(" or ")}, so it was left alone. Put the name back, or change the settings here.` };
  }
  const names = columnNames(tab.rows[at], width);
  const options: ImportOptions = { ...settings, mapping: names.map((n) => (settings.columns[n] ?? "ignore") as Target) };
  const body = tab.rows.map((cells, i) => ({ row: i + 1, cells })).slice(at + 1).filter((r) => r.cells.some((c, i) => c.trim() && options.mapping[i] !== "ignore"));
  const year = isYear(tab.name) ? tab.name.trim() : null;
  return {
    ok: true,
    rows: planImport(tab.rows[at], body, options, [], new Set()).rows.map((r) => {
      const page = tab.name;
      // Finished or put down with no date, on a page for a year: it was that year. A date that
      // couldn't be read stays a question.
      if (!year || !r.reading || r.reading.endedOn || r.unread.includes("finished") || (r.status !== "finished" && r.status !== "dnf")) return { ...r, page };
      if (r.reading.startedOn && r.reading.startedOn.slice(0, 4) > year) return { ...r, page };
      return { ...r, page, ended: year, reading: { ...r.reading, endedOn: year } };
    }),
  };
}

// ---------------------------------------------------------------------------
// What the sheet says about a row, in the same shape the shelf uses
// ---------------------------------------------------------------------------

type SeriesValue = { name: string; number: number | null } | null;
export type BookValues = Partial<Pick<BookInput, "title" | "subtitle" | "description" | "isbn" | "published" | "pageCount" | "authors" | "genres" | "subgenres" | "tropes" | "moods">> & { series?: SeriesValue };
export type ReadingValues = Partial<Pick<ReadingInput, "status" | "startedOn" | "endedOn" | "rating" | "review" | "notes" | "format" | "source" | "positive" | "negative" | "dnfReasons" | "dnfWhere">>;
/** The values a row last gave. A field that was never mapped, or couldn't be read, is absent. */
export type Base = { book: BookValues; reading: ReadingValues | null; tbr: boolean };

const BOOK_FIELDS: Record<keyof BookValues, Target> = {
  title: "title", subtitle: "subtitle", description: "description", isbn: "isbn", published: "published", pageCount: "pages",
  authors: "author", genres: "genre", subgenres: "subgenre", tropes: "trope", moods: "mood", series: "series",
};
const READING_FIELDS: Record<keyof ReadingValues, Target> = {
  status: "status", startedOn: "started", endedOn: "finished", rating: "rating", review: "review", notes: "notes", format: "format", source: "source",
  positive: "positive", negative: "negative", dnfReasons: "dnfReason", dnfWhere: "dnfWhere",
};

/** What a row says, checked and tidied. Null when it can't be saved, with why. */
export function valuesOf(row: SheetRow, settings: SheetSettings): { ok: true; value: Base } | { ok: false; error: string } {
  const book = parse(BookSchema, row.book);
  if (!book.ok) return book;
  const reading = row.reading ? parse(ReadingSchema, row.reading) : null;
  if (reading && !reading.ok) return reading;
  const mapped = new Set(Object.values(settings.columns));
  const given = (t: Target) => mapped.has(t) && !row.unread.includes(t);
  const pick = (fields: Record<string, Target>, from: Record<string, unknown>, always: string[]) =>
    Object.fromEntries(Object.entries(fields).flatMap(([f, t]) => (from[f] !== undefined && (always.includes(f) || given(t)) ? [[f, from[f]]] : [])));
  const series = book.value.series[0];
  return {
    ok: true,
    value: {
      book: pick(BOOK_FIELDS, { ...book.value, series: series && !row.unread.includes("seriesNumber") ? { name: series.name, number: series.number } : series ? undefined : null }, ["title"]) as BookValues,
      // The end date is also known from the page's year, so it doesn't need a column.
      reading: reading ? (pick(READING_FIELDS, reading.value, ["status", ...(reading.value.endedOn ? ["endedOn"] : [])]) as ReadingValues) : null,
      tbr: row.tbr,
    },
  };
}

// ---------------------------------------------------------------------------
// Which row is which
// ---------------------------------------------------------------------------

export type Link = { rowKey: string; page: string; rowNumber: number; bookId: string | null; readingId: string | null; base: Base; raw: Record<string, string>; message: string | null };

const keyOf = (book: BookValues) => matchKey(book.title ?? "", book.authors?.[0]);
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const surname = (author: string) => author.split(" ").at(-1);

/**
 * Pairs rows with the ones seen before, wherever they've moved to. A sheet has no ids, so a
 * row is known by its title and author; rereads of one book are told apart by their dates.
 */
export function pairRows(rows: { row: SheetRow; values: Base }[], links: Link[], settings: SheetSettings): Map<SheetRow, Link> {
  const pairs = new Map<SheetRow, Link>();
  const free = new Set(links);
  const take = (row: SheetRow, link: Link) => (pairs.set(row, link), free.delete(link));

  const likeness = (row: SheetRow, values: Base, link: Link) => {
    const [a, b] = [values.reading, link.base.reading];
    const same = (f: "startedOn" | "endedOn") => (a?.[f] && a[f] === b?.[f] ? 4 : 0);
    return (sameJson(sorted(row.raw), sorted(link.raw)) ? 16 : 0) + same("endedOn") + same("startedOn") + (row.page === link.page ? 2 : 0) + (row.page === link.page && row.row === link.rowNumber ? 1 : 0);
  };
  const byKey = new Map<string, Link[]>();
  for (const l of links) byKey.set(keyOf(l.base.book), [...(byKey.get(keyOf(l.base.book)) ?? []), l]);
  rows
    .flatMap(({ row, values }) => (byKey.get(keyOf(values.book)) ?? []).map((link) => ({ row, link, score: likeness(row, values, link) })))
    .sort((x, y) => y.score - x.score)
    .forEach(({ row, link }) => !pairs.has(row) && free.has(link) && take(row, link));

  // A title or author that was corrected: exactly one unclaimed row it could have been.
  const retitled = (row: SheetRow, values: Base, link: Link) => {
    const [title, author] = keyOf(values.book).split("|");
    const [oldTitle, oldAuthor] = keyOf(link.base.book).split("|");
    if (title === oldTitle && (!author || !oldAuthor || surname(author) === surname(oldAuthor))) return true;
    const rest = (raw: Record<string, string>) => sorted(Object.fromEntries(Object.entries(raw).filter(([name]) => !["title", "author"].includes(settings.columns[name] ?? "ignore"))));
    const words = Object.entries(row.raw).filter(([name, v]) => v.trim() && !["title", "author", "ignore", "status", "genre", "subgenre"].includes(settings.columns[name] ?? "ignore")).length;
    return row.page === link.page && words > 0 && sameJson(rest(row.raw), rest(link.raw));
  };
  const left = rows.filter(({ row }) => !pairs.has(row));
  const candidates = left.map(({ row, values }) => ({ row, links: [...free].filter((l) => retitled(row, values, l)) }));
  for (const { row, links: could } of candidates)
    if (could.length === 1 && candidates.filter((c) => c.links.includes(could[0])).length === 1) take(row, could[0]);
  return pairs;
}
const sorted = (raw: Record<string, string>) => Object.entries(raw).sort(([a], [b]) => (a < b ? -1 : 1));

/** A key no other row of this sheet has. The same sheet always gives the same keys. */
export function newRowKey(values: BookValues, taken: Set<string>): string {
  const key = keyOf(values).slice(0, 1100);
  for (let n = 1; ; n++) if (!taken.has(`${key}|${n}`)) return `${key}|${n}`;
}

/**
 * The reading already on the shelf that this row is about, for a row not seen before.
 * alone: it's the sheet's only row for the book.
 */
export function findReading(readings: Reading[], values: ReadingValues, alone: boolean): Reading | null {
  const open = (s?: string | null) => s === "reading" || s === "paused";
  const agrees = (a?: string | null, b?: string | null) => !a || !b || (dateSpan(a).from <= dateSpan(b).to && dateSpan(b).from <= dateSpan(a).to);
  const start = readings.filter((r) => agrees(r.startedOn, values.startedOn));
  if (open(values.status)) return start.find((r) => open(r.status)) ?? null;
  const exact = start.find((r) => r.status === values.status && r.endedOn === (values.endedOn ?? null));
  if (exact) return exact;
  if (!alone || start.length !== 1 || readings.length !== 1) return null;
  const [only] = start;
  // Still open here and ended in the sheet, or the same ending with a vaguer date.
  return open(only.status) || (only.status === values.status && agrees(only.endedOn, values.endedOn)) ? only : null;
}

// ---------------------------------------------------------------------------
// Which side wins
// ---------------------------------------------------------------------------

const blank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
const names = (list: string[]) => [...new Set(list.map(nameKey))].sort();
export function sameValue(a: unknown, b: unknown): boolean {
  if (blank(a) || blank(b)) return blank(a) && blank(b);
  if (Array.isArray(a) && Array.isArray(b)) return sameJson(names(a), names(b));
  return a === b;
}

/** "write" the sheet's value, leave things as they are ("same"), or "keep" the owner's edit over a new value. */
export function decide(field: { known: boolean; base: unknown; current: unknown; sheet: unknown; automated?: boolean }): "write" | "same" | "keep" {
  const { known, base, current, sheet, automated = false } = field;
  if (sameValue(sheet, current)) return "same";
  if (known && sameValue(sheet, base)) return "same";
  // Looked-up details give way to the sheet, but not to a cell being emptied.
  if (known) return sameValue(current, base) || (automated && !blank(sheet)) ? "write" : "keep";
  return blank(current) ? "write" : blank(sheet) ? "same" : "keep";
}

const LABELS: Partial<Record<string, string>> = {
  status: "status", startedOn: "start date", endedOn: "finish date", rating: "rating", review: "review", notes: "notes", format: "format", source: "source",
  positive: "what you liked", negative: "what you didn’t", dnfReasons: "why you stopped", dnfWhere: "where you stopped",
  title: "title", subtitle: "subtitle", description: "description", isbn: "ISBN", published: "publication date", pageCount: "page count", authors: "author",
  genres: "genre", subgenres: "subgenre", tropes: "tropes", moods: "mood", series: "series",
};

export type CurrentBook = ShelfBook & { description?: string | null; manualFields: string[] };

export function mergeBook(current: CurrentBook, sheet: BookValues, base: BookValues | null): { patch: Partial<BookInput>; kept: string[] } {
  const patch: Record<string, unknown> = {};
  const kept: string[] = [];
  for (const f of Object.keys(sheet) as (keyof BookValues)[]) {
    if (f === "series") continue;
    const known = base !== null && f in base;
    const automated = (PROTECTED as readonly string[]).includes(f) && !current.manualFields.includes(f);
    const what = decide({ known, base: base?.[f], current: current[f], sheet: sheet[f], automated });
    if (what === "write") patch[f] = sheet[f];
    else if (what === "keep" && known) kept.push(LABELS[f] ?? f);
  }
  if (sheet.series !== undefined) {
    const known = base?.series !== undefined;
    const of = (s: SeriesValue | undefined) => (s ? `${nameKey(s.name)}#${s.number ?? ""}` : null);
    const find = (s: SeriesValue | undefined) => (s ? current.series.find((x) => nameKey(x.name) === nameKey(s.name)) : undefined);
    const now = find(sheet.series) ?? find(base?.series) ?? (known && base?.series ? undefined : current.series[0]);
    const what = decide({ known, base: of(base?.series), current: of(now ?? null), sheet: of(sheet.series), automated: !current.manualFields.includes("series") });
    if (what === "write") patch.series = [...current.series.filter((x) => x !== now), ...(sheet.series ? [{ ...sheet.series, kind: now?.kind ?? "main" }] : [])].map(({ name, number, kind }) => ({ name, number, kind }));
    else if (what === "keep" && known) kept.push(LABELS.series!);
  }
  return { patch: patch as Partial<BookInput>, kept };
}

export function mergeReading(current: Reading, sheet: ReadingValues, base: ReadingValues | null): { patch: ReadingValues; kept: string[] } {
  const patch: Record<string, unknown> = {};
  const kept: string[] = [];
  const open = (s?: string | null) => s === "reading" || s === "paused";
  // First meeting of a reading still open here with a row that says it ended: it moved on.
  const movedOn = base === null && open(current.status) && !open(sheet.status);
  for (const f of Object.keys(sheet) as (keyof ReadingValues)[]) {
    const known = base !== null && f in base;
    const what = movedOn && (f === "status" || f === "endedOn") ? "write" : decide({ known, base: base?.[f], current: current[f], sheet: sheet[f] });
    if (what === "write") patch[f] = sheet[f];
    else if (what === "keep") kept.push(LABELS[f] ?? f);
  }
  const status = (patch.status ?? current.status) as string;
  // How it ended belongs with the status, so it follows whichever side the status came from.
  const drop = (f: string) => {
    if (!(f in patch)) return;
    if (!blank(patch[f])) kept.push(LABELS[f] ?? f);
    delete patch[f];
  };
  if (kept.includes("status")) ["endedOn", "dnfReasons", "dnfWhere"].forEach(drop);
  if (open(status)) drop("endedOn");
  if (status !== "dnf") ["dnfReasons", "dnfWhere"].forEach(drop);
  return { patch: patch as ReadingValues, kept: [...new Set(kept)] };
}

export const keptMessage = (kept: string[]) => (kept.length ? `Kept your ${kept.length > 1 ? `${kept.slice(0, -1).join(", ")} and ${kept.at(-1)}` : kept[0]} from The Bookshelf.` : null);
