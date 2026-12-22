/** Saves planned import rows, one at a time, recording what happened to each. Safe to run again. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { check, isId, loadBook, loadShelf } from "../data";
import { findDuplicates, matchKey } from "../model";
import { BookSchema, ReadingSchema, bad, createBook, manualFields, ok, parse, readingPayload, refused, type BookInput, type Result } from "../write";
import type { Existing } from "./plan";

export async function importContext(supabase: SupabaseClient): Promise<{ existing: Existing[]; importedKeys: string[] }> {
  const shelf = await loadShelf(supabase);
  const keys: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("readings").select("import_key").not("import_key", "is", null).order("id").range(from, from + 999);
    check("read earlier imports", error);
    keys.push(...(data ?? []).map((r) => r.import_key as string));
    if ((data ?? []).length < 1000) break;
  }
  return {
    existing: shelf.map((b) => ({
      id: b.id,
      matchKey: b.matchKey,
      isbn: b.isbn,
      provider: b.provider,
      providerKey: b.providerKey,
      tbr: b.tbr !== null,
      readings: b.readings.map((r) => ({ status: r.status, endedOn: r.endedOn, startedOn: r.startedOn })),
    })),
    importedKeys: keys,
  };
}

const RowSchema = z.object({
  row: z.number().int().min(1).max(1_000_000),
  action: z.enum(["new", "add", "skip", "error"]),
  notes: z.array(z.string().max(1000)).max(40),
  raw: z.record(z.string().max(500), z.string().max(110_000)),
  book: z.unknown(),
  reading: z.unknown(),
  tbr: z.boolean(),
  importKey: z.string().min(1).max(1000),
});
const BatchSchema = z.object({ importId: z.string().refine(isId), fileName: z.string().max(300), mapping: z.record(z.string(), z.unknown()), rows: z.array(RowSchema).max(100) });
export type ImportBatch = z.input<typeof BatchSchema>;
export type RowOutcome = { row: number; outcome: "imported" | "skipped" | "failed"; message: string };

/** Only what an existing book is missing; nothing it already says is replaced. */
export function fillBlanks(book: { [K in keyof BookInput]?: unknown }, input: BookInput): Partial<BookInput> {
  const blank = (v: unknown) => v === null || v === undefined || (Array.isArray(v) && !v.length);
  const fields = ["subtitle", "description", "isbn", "published", "pageCount", "authors", "genres", "subgenres", "tropes", "moods", "series"] as const;
  return Object.fromEntries(fields.filter((f) => blank(book[f]) && !blank(input[f])).map((f) => [f, input[f]]));
}

export async function runImport(supabase: SupabaseClient, raw: unknown): Promise<Result<RowOutcome[]>> {
  const batch = parse(BatchSchema, raw);
  if (!batch.ok) return batch;
  const { importId, fileName, mapping, rows } = batch.value;
  const record = await supabase.from("book_imports").upsert({ id: importId, file_name: fileName, mapping }, { onConflict: "id", ignoreDuplicates: true });
  const stop = refused(record.error);
  if (stop) return stop;

  const { data: known, error } = await supabase.from("books").select("id, match_key, isbn, provider, provider_key").limit(1000);
  check("read your books", error);
  let shelf = (known ?? []).map((b) => ({ id: b.id as string, matchKey: b.match_key as string, isbn: b.isbn as string | null, provider: b.provider as string | null, providerKey: b.provider_key as string | null }));
  if (shelf.length === 1000) shelf = (await loadShelf(supabase)).map(({ id, matchKey, isbn, provider, providerKey }) => ({ id, matchKey, isbn, provider, providerKey }));

  const outcomes: RowOutcome[] = [];
  for (const row of rows) {
    let bookId: string | null = null;
    let outcome: RowOutcome["outcome"] = "imported";
    let message = row.notes.join(" ");
    if (row.action === "skip") outcome = "skipped";
    else if (row.action === "error") outcome = "failed";
    else {
      try {
        const saved = await saveRow(row);
        if (saved.ok) bookId = saved.value;
        else {
          outcome = "failed";
          message = saved.error;
        }
      } catch {
        outcome = "failed";
        message = "This row couldn’t be saved. Run the import again to retry it.";
      }
    }
    // A retry of the same import updates its record rather than adding another.
    const { error: logError } = await supabase
      .from("book_import_rows")
      .upsert({ import_id: importId, row_number: row.row, outcome, message: message || null, raw: row.raw, book_id: bookId }, { onConflict: "import_id,row_number" });
    check("keep the import record", logError);
    outcomes.push({ row: row.row, outcome, message });
  }
  return ok(outcomes);

  async function saveRow(row: (typeof rows)[number]): Promise<Result<string>> {
    const book = parse(BookSchema, row.book);
    if (!book.ok) return book;
    const reading = row.reading ? parse(ReadingSchema, row.reading) : null;
    if (reading && !reading.ok) return reading;
    const input = book.value;
    const match = findDuplicates({ title: input.title, author: input.authors[0], isbn: input.isbn }, shelf)[0];
    let id = match?.id;
    if (id) {
      const before = await loadBook(supabase, id);
      if (!before) return bad("That book was removed while importing.");
      const fill = fillBlanks(before, input);
      if (Object.keys(fill).length) {
        const terms = { ...(fill.genres ? { genre: fill.genres } : {}), ...(fill.subgenres ? { subgenre: fill.subgenres } : {}), ...(fill.tropes ? { trope: fill.tropes } : {}), ...(fill.moods ? { mood: fill.moods } : {}) };
        const { error } = await supabase.rpc("shelf_save_book", {
          p: {
            id,
            ...(fill.subtitle ? { subtitle: fill.subtitle } : {}),
            ...(fill.description ? { description: fill.description } : {}),
            ...(fill.isbn ? { isbn: fill.isbn } : {}),
            ...(fill.published ? { published: fill.published } : {}),
            ...(fill.pageCount ? { page_count: fill.pageCount } : {}),
            ...(fill.authors ? { authors: fill.authors, match_key: matchKey(before.title, fill.authors[0]) } : {}),
            ...(fill.series ? { series: fill.series } : {}),
            ...(Object.keys(terms).length ? { terms } : {}),
            ...(fill.genres ? { primary_genre: input.primaryGenre ?? fill.genres[0] } : {}),
            manual_fields: [...new Set([...before.manualFields, ...manualFields(fill, null)])],
          },
        });
        const stop = refused(error);
        if (stop) return stop;
      }
    } else {
      const made = await createBook(supabase, crypto.randomUUID(), row.book);
      if (!made.ok) return made;
      id = made.value;
      shelf.push({ id, matchKey: matchKey(input.title, input.authors[0]), isbn: input.isbn, provider: null, providerKey: null });
    }
    if (reading?.ok) {
      const { data: done } = await supabase.from("readings").select("id").eq("import_key", row.importKey).maybeSingle();
      if (!done) {
        const { error } = await supabase.rpc("shelf_save_reading", { p: { book_id: id, ...readingPayload(reading.value), import_key: row.importKey } });
        if (error?.code === "23505") return bad("You’re already part-way through this book, so a second open reading wasn’t added.");
        const stop = refused(error);
        if (stop) return stop;
      }
    } else if (row.tbr) {
      const { error } = await supabase.rpc("shelf_save_book", { p: { id, tbr: true } });
      const stop = refused(error);
      if (stop) return stop;
    }
    return ok(id);
  }
}
