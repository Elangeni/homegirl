/**
 * Writes for The Bookshelf. Everything from the browser is checked here before it reaches
 * the database, which checks the essentials again. Takes the signed-in owner's client.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { COVERS, check, isId, loadBook, type DbError } from "./data";
import { STARTER_TERMS, isPartialDate, isDay, isRating, matchKey, nameKey, normalizeIsbn, startsAfterEnd, type BookState } from "./model";

export type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const bad = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Problems the owner can fix come back as messages; anything else is thrown. */
export function refused(error: DbError): { ok: false; error: string } | null {
  if (!error) return null;
  if (error.code === "P0001") return bad(error.message);
  if (error.code === "23503" || error.code === "42501") return bad("That isn’t on your shelf any more. Refresh and try again.");
  if (error.code === "23514" || error.code === "22003" || error.code === "22001") return bad("One of those values isn’t valid. Check the dates and numbers.");
  if (error.code === "23505") return bad("That’s already recorded.");
  throw new Error(error.message);
}

// Blank text is "not known", stored as null.
const text = (max: number) => z.string().max(max).nullish().transform((v) => (v?.trim() ? v.trim() : null));
/** Reviews and notes keep every space and line break exactly as written. */
const verbatim = z.string().max(100_000).nullish().transform((v) => (v && v.trim() ? v.replace(/\r\n/g, "\n") : null));
const id = z.string().refine(isId, "That isn’t a valid id.");
const optionalId = z.union([id, z.literal(""), z.null()]).optional().transform((v) => v || null);
const partial = z.string().nullish().transform((v) => v?.trim() || null).refine((v) => v === null || isPartialDate(v), "Dates look like 2024, 2024-03 or 2024-03-09.");
const day = z.string().nullish().transform((v) => v?.trim() || null).refine((v) => v === null || isDay(v), "Choose a full date.");
const names = (max: number) => z.array(z.string().max(200)).max(max).transform((list) => dedupe(list));
const oneOf = <T extends string>(...values: [T, ...T[]]) =>
  z.union([z.enum(values), z.literal(""), z.null()]).optional().transform((v) => (v || null) as T | null);
const httpUrl = z.string().max(2000).refine((v) => /^https?:\/\/\S+$/i.test(v) && URL.canParse(v), "Links start with https://");

export function dedupe(list: string[]): string[] {
  const seen = new Set<string>();
  return list.map((v) => v.replace(/\s+/g, " ").trim()).filter((v) => {
    const k = nameKey(v);
    return v && !seen.has(k) && seen.add(k);
  });
}

const format = oneOf("physical", "ebook", "audiobook");
const accessKind = oneOf("physical", "ebook", "audiobook", "library", "kindle_unlimited", "subscription", "borrowed", "other");

export function parse<S extends z.ZodType>(schema: S, input: unknown): Result<z.infer<S>> {
  const r = schema.safeParse(input);
  if (r.success) return ok(r.data);
  const issue = r.error.issues[0];
  const field = String(issue.path[0] ?? "");
  const message = /^(Invalid|Too|Expected)/.test(issue.message) ? `Check ${field ? `the ${field.replace(/([A-Z])/g, " $1").toLowerCase()}` : "the form"} and try again.` : issue.message;
  return bad(message);
}

// ---------------------------------------------------------------------------
// Books
// ---------------------------------------------------------------------------

export const BookSchema = z.object({
  title: z.string().transform((v) => v.replace(/\s+/g, " ").trim()).refine((v) => v.length > 0, "Give the book a title.").refine((v) => v.length <= 500, "That title is too long."),
  subtitle: text(500),
  description: text(20_000),
  isbn: z.string().nullish().transform((v) => v?.trim() || null).refine((v) => v === null || normalizeIsbn(v) !== null, "That ISBN doesn’t check out. Look for a typo, or leave it blank.").transform((v) => normalizeIsbn(v)),
  published: partial,
  pageCount: z.number().int().min(1, "Pages should be 1 or more.").max(100_000).nullish().transform((v) => v ?? null),
  authors: names(20),
  primaryGenre: text(100),
  genres: names(30),
  subgenres: names(30),
  tropes: names(50),
  moods: names(30),
  links: z.array(z.object({ label: z.string().max(100).transform((v) => v.trim()), url: httpUrl })).max(20),
  series: z
    .array(
      z.object({
        name: z.string().max(300).transform((v) => v.trim()),
        number: z.number().min(0).max(9999).nullish().transform((v) => (v == null ? null : Math.round(v * 100) / 100)),
        kind: z.enum(["main", "novella", "side_story"]).default("main"),
      }),
    )
    .max(10)
    .transform((list) => list.filter((s) => s.name)),
  provider: text(50),
  providerKey: text(200),
});
export type BookInput = z.infer<typeof BookSchema>;
export type BookDraft = z.input<typeof BookSchema>;

/** Fields a refresh may fill, and so the ones a hand edit protects. */
export const PROTECTED = ["title", "subtitle", "description", "isbn", "published", "pageCount", "authors", "genres", "subgenres", "tropes", "series", "cover"] as const;
export type ProtectedField = (typeof PROTECTED)[number];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isBlank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);

/** What the owner set by hand: anything that differs from where it started, including fields they emptied. */
export function manualFields(input: Partial<BookInput>, before: Partial<Record<string, unknown>> | null): ProtectedField[] {
  return PROTECTED.filter((f) => f !== "cover" && f in input && (before ? !same(input[f as keyof BookInput], before[f]) : !isBlank(input[f as keyof BookInput])));
}

export function bookPayload(input: Partial<BookInput>) {
  const p: Record<string, unknown> = {};
  const put = (key: string, value: unknown) => value !== undefined && (p[key] = value);
  put("title", input.title);
  put("subtitle", input.subtitle);
  put("description", input.description);
  put("isbn", input.isbn);
  put("published", input.published);
  put("page_count", input.pageCount);
  put("authors", input.authors);
  put("links", input.links);
  put("series", input.series);
  put("provider", input.provider);
  put("provider_key", input.providerKey);
  const terms: Record<string, string[]> = {};
  if (input.genres) terms.genre = dedupe([...(input.primaryGenre ? [input.primaryGenre] : []), ...input.genres]);
  if (input.subgenres) terms.subgenre = input.subgenres;
  if (input.tropes) terms.trope = input.tropes;
  if (input.moods) terms.mood = input.moods;
  if (Object.keys(terms).length) p.terms = terms;
  put("primary_genre", input.genres ? (input.primaryGenre ?? input.genres[0] ?? null) : input.primaryGenre);
  if (input.title !== undefined && input.authors !== undefined) p.match_key = matchKey(input.title, input.authors[0]);
  return p;
}

/** Adds a book. The id comes from the browser, so a repeated save makes one book. */
export async function createBook(
  supabase: SupabaseClient,
  bookId: unknown,
  draft: unknown,
  { prefill = null, tbr = false }: { prefill?: Partial<Record<string, unknown>> | null; tbr?: boolean } = {},
): Promise<Result<string>> {
  if (!isId(bookId)) return bad("Something went wrong with this form. Reload and try again.");
  const input = parse(BookSchema, draft);
  if (!input.ok) return input;
  const { data, error } = await supabase.rpc("shelf_save_book", {
    p: { id: bookId, ...bookPayload(input.value), manual_fields: manualFields(input.value, prefill), ...(tbr ? { tbr: true } : {}) },
  });
  return refused(error) ?? ok(data as string);
}

/** Saves an edit. Every field that changed is marked as the owner's, so no refresh will touch it. */
export async function editBook(supabase: SupabaseClient, bookId: string, draft: unknown): Promise<Result<string>> {
  const input = parse(BookSchema.omit({ provider: true, providerKey: true }), draft);
  if (!input.ok) return input;
  const before = await loadBook(supabase, bookId);
  if (!before) return bad("That book isn’t on your shelf any more.");
  const was = { ...before, genres: before.genres, series: before.series.map((s) => ({ name: s.name, number: s.number, kind: s.kind })) };
  const manual = new Set([...before.manualFields, ...manualFields(input.value, was)]);
  const { error } = await supabase.rpc("shelf_save_book", { p: { id: bookId, ...bookPayload(input.value), manual_fields: [...manual] } });
  return refused(error) ?? ok(bookId);
}

export async function deleteBooks(supabase: SupabaseClient, ids: string[]): Promise<Result<number>> {
  const clean = ids.filter(isId);
  if (!clean.length) return bad("Choose a book first.");
  const { data, error } = await supabase.from("books").delete().in("id", clean).select("id, cover_path");
  check("delete the book", error);
  const paths = (data ?? []).flatMap((b) => (b.cover_path ? [b.cover_path as string] : []));
  if (paths.length) await supabase.storage.from(COVERS).remove(paths);
  return ok(data?.length ?? 0);
}

export const BulkSchema = z.object({
  ids: z.array(id).min(1, "Choose a book first.").max(500),
  kind: z.enum(["genre", "subgenre", "trope", "mood"]),
  add: names(20),
  remove: names(20),
});

/** Adds or removes categories across several books. Counts as a hand edit on each. */
export async function bulkTag(supabase: SupabaseClient, raw: unknown): Promise<Result<number>> {
  const input = parse(BulkSchema, raw);
  if (!input.ok) return input;
  const { ids, kind, add, remove } = input.value;
  if (!add.length && !remove.length) return bad("Type a tag to add or remove.");
  const field = { genre: "genres", subgenre: "subgenres", trope: "tropes", mood: null }[kind];
  const { data, error } = await supabase.from("books").select("id, manual_fields, book_term_links(book_terms(kind, name))").in("id", ids);
  check("read those books", error);
  const gone = new Set(remove.map(nameKey));
  for (const b of (data ?? []) as unknown as { id: string; manual_fields: string[]; book_term_links: { book_terms: { kind: string; name: string } }[] }[]) {
    const now = b.book_term_links.filter((l) => l.book_terms.kind === kind).map((l) => l.book_terms.name);
    const next = dedupe([...now, ...add]).filter((n) => !gone.has(nameKey(n)));
    const { error: saveError } = await supabase.rpc("shelf_save_book", {
      p: { id: b.id, terms: { [kind]: next }, ...(field ? { manual_fields: [...new Set([...b.manual_fields, field])] } : {}) },
    });
    const stop = refused(saveError);
    if (stop) return stop;
  }
  return ok(data?.length ?? 0);
}

export async function setTbr(supabase: SupabaseClient, bookId: string, wanted: boolean): Promise<Result> {
  if (!isId(bookId)) return bad("Choose a book first.");
  const { data } = await supabase.from("books").select("id").eq("id", bookId).maybeSingle();
  if (!data) return bad("That book isn’t on your shelf any more.");
  const { error } = await supabase.rpc("shelf_save_book", { p: { id: bookId, tbr: wanted } });
  return refused(error) ?? ok(undefined);
}

export async function orderTbr(supabase: SupabaseClient, ids: string[]): Promise<Result> {
  const { error } = await supabase.rpc("shelf_order_tbr", { p_books: ids.filter(isId) });
  return refused(error) ?? ok(undefined);
}

// ---------------------------------------------------------------------------
// Readings
// ---------------------------------------------------------------------------

export const ReadingSchema = z
  .object({
    status: z.enum(["reading", "paused", "finished", "dnf"], "Choose a status."),
    startedOn: partial,
    endedOn: partial,
    progress: z.number().int().min(0, "Progress can’t be negative.").nullish().transform((v) => v ?? null),
    progressUnit: oneOf("page", "percent"),
    rating: z.number().nullish().transform((v) => v || null).refine((v) => v === null || isRating(v), "Ratings go from half a star to five, in halves."),
    review: verbatim,
    notes: verbatim,
    format,
    source: accessKind,
    subscriptionId: optionalId,
    dnfWhere: text(500),
    dnfFeeling: oneOf("disliked", "not_in_mood"),
    dnfRevisit: oneOf("yes", "maybe", "no"),
    positive: names(50),
    negative: names(50),
    dnfReasons: names(50),
  })
  .partial()
  .refine((r) => !startsAfterEnd(r.startedOn ?? null, r.endedOn ?? null), "The start date is after the end date.")
  .refine((r) => r.progressUnit !== "percent" || (r.progress ?? 0) <= 100, "A percentage goes up to 100.");
export type ReadingInput = z.infer<typeof ReadingSchema>;
export type ReadingDraft = z.input<typeof ReadingSchema>;

export function readingPayload(input: ReadingInput): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  const map: [keyof ReadingInput, string][] = [
    ["status", "status"], ["startedOn", "started_on"], ["endedOn", "ended_on"], ["rating", "rating"], ["review", "review"], ["notes", "notes"],
    ["format", "format"], ["source", "source"], ["subscriptionId", "subscription_id"], ["dnfWhere", "dnf_where"], ["dnfFeeling", "dnf_feeling"], ["dnfRevisit", "dnf_revisit"],
  ];
  for (const [from, to] of map) if (input[from] !== undefined) p[to] = input[from];
  if (input.progress !== undefined) {
    p.progress = input.progress;
    p.progress_unit = input.progress === null ? null : (input.progressUnit ?? "page");
  }
  const terms: Record<string, string[]> = {};
  if (input.positive) terms.positive = input.positive;
  if (input.negative) terms.negative = input.negative;
  if (input.dnfReasons) terms.dnf_reason = input.dnfReasons;
  // Moving away from an outcome clears what only that outcome has.
  if (input.status === "reading" || input.status === "paused") p.ended_on = null;
  if (input.status && input.status !== "dnf") {
    Object.assign(p, { dnf_where: null, dnf_feeling: null, dnf_revisit: null });
    terms.dnf_reason = [];
  }
  if (Object.keys(terms).length) p.terms = terms;
  return p;
}

/** Records one time through a book, new or existing. readingId from the browser makes a repeat harmless. */
export async function saveReading(supabase: SupabaseClient, bookId: string, readingId: unknown, draft: unknown): Promise<Result<string>> {
  if (!isId(bookId) || !isId(readingId)) return bad("Something went wrong with this form. Reload and try again.");
  const input = parse(ReadingSchema, draft);
  if (!input.ok) return input;
  const { data: existing, error: readError } = await supabase.from("readings").select("id, book_id, status, started_on, ended_on").eq("id", readingId).maybeSingle();
  check("read your history", readError);
  if (!existing && !input.value.status) return bad("Choose a status.");
  if (existing && existing.book_id !== bookId) return bad("That reading belongs to another book.");
  const start = input.value.startedOn !== undefined ? input.value.startedOn : (existing?.started_on ?? null);
  const end = input.value.endedOn !== undefined ? input.value.endedOn : (existing?.ended_on ?? null);
  if (startsAfterEnd(start, end)) return bad("The start date is after the end date.");
  const { data, error } = await supabase.rpc("shelf_save_reading", { p: { id: readingId, book_id: bookId, ...readingPayload(input.value) } });
  if (error?.code === "23505") return bad("You’re already in the middle of this one. Finish, pause or remove that reading first.");
  return refused(error) ?? ok(data as string);
}

/**
 * A one-tap status change. Starting, resuming and pausing act on the open reading, or
 * begin a new one; finished and dnf close it. A book already finished stays finished:
 * starting it again is a reread with its own row.
 */
export async function changeState(supabase: SupabaseClient, bookId: string, to: BookState, today: string, newId: unknown): Promise<Result> {
  if (!isId(bookId) || !isDay(today)) return bad("Choose a book first.");
  const { data, error } = await supabase.from("readings").select("id, status").eq("book_id", bookId).in("status", ["reading", "paused"]).maybeSingle();
  check("read your history", error);
  if (to === "want") {
    if (data) return bad("You’re part-way through this one. Remove that reading first if you’d rather save it for later.");
    return setTbr(supabase, bookId, true);
  }
  if (to === "paused" && !data) return bad("There’s nothing to pause yet.");
  if (data?.status === to) return ok(undefined);
  const draft: ReadingDraft = { status: to };
  if (to === "finished" || to === "dnf") draft.endedOn = today;
  if (!data && to === "reading") draft.startedOn = today;
  const saved = await saveReading(supabase, bookId, data?.id ?? newId, draft);
  return saved.ok ? ok(undefined) : saved;
}

export async function deleteReading(supabase: SupabaseClient, readingId: string): Promise<Result> {
  const { error } = await supabase.from("readings").delete().eq("id", readingId);
  return refused(error) ?? ok(undefined);
}

// ---------------------------------------------------------------------------
// Small records: one schema and one table each
// ---------------------------------------------------------------------------

const clock = z.string().nullish().transform((v) => v?.trim() || null).refine((v) => v === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Times look like 19:30.");
const amount = z.number("Enter a price.").min(0, "Prices can’t be negative.").max(99_999).transform((v) => Math.round(v * 100) / 100);

export const RECORDS = {
  quote: {
    table: "book_quotes",
    schema: z.object({ book_id: id, reading_id: optionalId, body: z.string().max(10_000).refine((v) => v.trim(), "Type the quote first."), location: text(200) }),
  },
  access: {
    table: "book_access",
    schema: z
      .object({
        book_id: id,
        kind: accessKind.refine((v) => v !== null, "Choose how you have it."),
        format,
        provider: text(200),
        subscription_id: optionalId,
        borrowed_on: day,
        due_on: day,
        returned_on: day,
        renewals: z.number().int().min(0).max(100).default(0),
        notes: text(5000),
      })
      .refine((a) => !a.due_on || !a.borrowed_on || a.due_on >= a.borrowed_on, "The due date is before the borrowed date.")
      .refine((a) => !a.returned_on || !a.borrowed_on || a.returned_on >= a.borrowed_on, "The return date is before the borrowed date."),
  },
  hold: {
    table: "book_holds",
    schema: z.object({
      book_id: id,
      library: text(200),
      format,
      placed_on: day,
      estimated_on: day,
      claim_by: day,
      status: z.enum(["waiting", "ready", "claimed", "canceled", "expired"]).default("waiting"),
      notes: text(5000),
    }),
  },
  subscription: {
    table: "reading_subscriptions",
    schema: z
      .object({
        name: z.string().trim().min(1, "Name the subscription.").max(100),
        started_on: day.refine((v) => v !== null, "When did it start?"),
        billing_months: z.number().int().min(1).max(36),
        currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a three-letter currency, like USD."),
        renews_on: day,
        canceled_on: day,
        notes: text(5000),
      })
      .refine((s) => !s.canceled_on || !s.started_on || s.canceled_on >= s.started_on, "It can’t be cancelled before it started."),
  },
  price: {
    table: "subscription_prices",
    schema: z.object({
      subscription_id: id,
      starts_on: day.refine((v) => v !== null, "When does this price start?"),
      amount,
      covers_months: z.number().int().min(1).max(36).nullish().transform((v) => v ?? null),
      promotional: z.boolean().default(false),
    }),
  },
  club: {
    table: "book_clubs",
    schema: z.object({ name: z.string().trim().min(1, "Name the club.").max(200), description: text(5000), cadence: text(200) }),
  },
  selection: {
    table: "club_selections",
    schema: z.object({ club_id: id, book_id: id, state: z.enum(["upcoming", "past"]).default("upcoming"), position: z.number().int().default(0) }),
  },
  meeting: {
    table: "club_meetings",
    schema: z.object({
      club_id: id,
      selection_id: optionalId,
      meets_on: day.refine((v) => v !== null, "Choose a date."),
      meets_at: clock,
      link: z.union([httpUrl, z.literal(""), z.null()]).optional().transform((v) => v || null),
      location: text(300),
    }),
  },
  clubNote: {
    table: "club_notes",
    schema: z.object({
      club_id: id,
      selection_id: optionalId,
      kind: z.enum(["question", "quote", "thought"]).default("thought"),
      body: z.string().max(10_000).refine((v) => v.trim(), "Write something first."),
    }),
  },
  entry: {
    table: "series_entries",
    schema: z
      .object({
        series_id: id,
        book_id: optionalId,
        title: text(500),
        number: z.number().min(0).max(9999).nullish().transform((v) => v ?? null),
        kind: z.enum(["main", "novella", "side_story"]).default("main"),
        release_date: partial,
        // Anything saved here was entered or corrected by hand, so lookups leave it alone.
        origin: z.literal("manual").default("manual"),
      })
      .refine((e) => e.book_id || e.title, "Give the installment a title."),
  },
} as const;
export type RecordKind = keyof typeof RECORDS;

/** Creates or updates a small record under an id made by the browser. */
export async function saveRecord(supabase: SupabaseClient, kind: RecordKind, recordId: unknown, raw: unknown): Promise<Result<string>> {
  if (!Object.hasOwn(RECORDS, kind) || !isId(recordId)) return bad("Something went wrong with this form. Reload and try again.");
  const { table, schema } = RECORDS[kind];
  const input = parse(schema as z.ZodType<Record<string, unknown>>, raw);
  if (!input.ok) return input;
  const { error } = await supabase.from(table).upsert({ id: recordId, ...input.value }, { onConflict: "id" });
  if (error?.code === "23505" && kind === "selection") return bad("That book is already one of this club’s selections.");
  if (error?.code === "23505" && kind === "price") return bad("There’s already a price starting that day. Edit that one instead.");
  if (error?.code === "23505" && kind === "entry") return bad("That book is already in this series.");
  return refused(error) ?? ok(recordId);
}

export async function deleteRecord(supabase: SupabaseClient, kind: RecordKind, recordId: unknown): Promise<Result> {
  if (!Object.hasOwn(RECORDS, kind) || !isId(recordId)) return bad("That doesn’t exist.");
  const { error } = await supabase.from(RECORDS[kind].table).delete().eq("id", recordId);
  return refused(error) ?? ok(undefined);
}

/** Marks a loan returned. The book, its other copies and its history all stay. */
export async function returnLoan(supabase: SupabaseClient, accessId: string, on: string | null): Promise<Result> {
  if (!isId(accessId) || (on !== null && !isDay(on))) return bad("Choose a loan first.");
  const { error } = await supabase.from("book_access").update({ returned_on: on }).eq("id", accessId);
  return refused(error) ?? ok(undefined);
}

export async function renewLoan(supabase: SupabaseClient, accessId: string, due: string): Promise<Result> {
  if (!isId(accessId) || !isDay(due)) return bad("Choose the new due date.");
  const { data, error } = await supabase.from("book_access").select("renewals, due_on").eq("id", accessId).maybeSingle();
  check("read the loan", error);
  if (!data) return bad("That loan doesn’t exist.");
  if (data.due_on === due) return ok(undefined);
  const saved = await supabase.from("book_access").update({ due_on: due, renewals: data.renewals + 1 }).eq("id", accessId).eq("renewals", data.renewals);
  return refused(saved.error) ?? ok(undefined);
}

export async function claimHold(supabase: SupabaseClient, holdId: string, borrowed: string, due: string | null): Promise<Result> {
  if (!isId(holdId) || !isDay(borrowed) || (due !== null && !isDay(due))) return bad("Choose the dates.");
  const { error } = await supabase.rpc("shelf_claim_hold", { p_hold: holdId, p_borrowed: borrowed, p_due: due });
  return refused(error) ?? ok(undefined);
}

export async function setCurrentSelection(supabase: SupabaseClient, selectionId: string): Promise<Result> {
  const { error } = await supabase.rpc("shelf_set_current_selection", { p_selection: selectionId });
  return refused(error) ?? ok(undefined);
}
export async function setSelectionState(supabase: SupabaseClient, selectionId: string, state: "upcoming" | "past"): Promise<Result> {
  if (state !== "upcoming" && state !== "past") return bad("Choose upcoming or past.");
  const { error } = await supabase.from("club_selections").update({ state }).eq("id", selectionId);
  return refused(error) ?? ok(undefined);
}
export async function archiveClub(supabase: SupabaseClient, clubId: string, archived: boolean): Promise<Result> {
  const { error } = await supabase.from("book_clubs").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", clubId);
  return refused(error) ?? ok(undefined);
}

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------

export const SeriesSchema = z.object({
  name: z.string().trim().min(1, "Name the series.").max(300),
  authors: names(20),
  description: text(20_000),
  publication: z.enum(["ongoing", "complete", "hiatus", "unknown"]).default("unknown"),
  statusChoice: oneOf("want_to_start", "in_progress", "caught_up", "completed", "on_hold", "abandoned"),
  notes: verbatim,
});

export async function saveSeries(supabase: SupabaseClient, seriesId: unknown, raw: unknown): Promise<Result<string>> {
  if (!isId(seriesId)) return bad("Something went wrong with this form. Reload and try again.");
  const input = parse(SeriesSchema, raw);
  if (!input.ok) return input;
  const s = input.value;
  const { error } = await supabase.from("series").upsert(
    { id: seriesId, name: s.name, name_key: nameKey(s.name), description: s.description, publication: s.publication, status_choice: s.statusChoice, notes: s.notes },
    { onConflict: "id" },
  );
  if (error?.code === "23505") return bad("You already have a series with that name.");
  const stop = refused(error);
  if (stop) return stop;
  const wanted: string[] = [];
  for (const name of s.authors) {
    const { data, error: authorError } = await supabase.rpc("shelf_author", { p_name: name });
    check("save the author", authorError);
    wanted.push(data as string);
  }
  if (wanted.length) {
    const linked = await supabase.from("series_authors").upsert(wanted.map((author_id, i) => ({ series_id: seriesId, author_id, position: i + 1 })), { onConflict: "series_id,author_id" });
    check("save the authors", linked.error);
  }
  let stale = supabase.from("series_authors").delete().eq("series_id", seriesId);
  if (wanted.length) stale = stale.not("author_id", "in", `(${wanted.join(",")})`);
  check("save the authors", (await stale).error);
  return ok(seriesId);
}

/** Deletes the series and its reading order. The books stay in the library. */
export async function deleteSeries(supabase: SupabaseClient, seriesId: string): Promise<Result> {
  if (!isId(seriesId)) return bad("That series doesn’t exist.");
  const { data, error } = await supabase.from("series").delete().eq("id", seriesId).select("cover_path").maybeSingle();
  check("delete the series", error);
  if (data?.cover_path) await supabase.storage.from(COVERS).remove([data.cover_path]);
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

/** Offers the starter tags once. After that the list is the owner's; deleted ones stay deleted. */
export async function ensureStarterTerms(supabase: SupabaseClient): Promise<void> {
  const key = "bookshelf.starter_tags";
  const { data } = await supabase.from("preferences").select("key").eq("key", key).maybeSingle();
  if (data) return;
  const rows = STARTER_TERMS.map((t) => ({ kind: t.kind, name: t.name, name_key: nameKey(t.name), aspect: t.aspect ?? null }));
  const made = await supabase.from("book_terms").upsert(rows, { onConflict: "owner_id,kind,name_key", ignoreDuplicates: true });
  check("set up your tags", made.error);
  await supabase.from("preferences").upsert({ key, value: true }, { onConflict: "owner_id,key" });
}

const TermSchema = z.object({
  kind: z.enum(["genre", "subgenre", "trope", "mood", "positive", "negative", "dnf_reason"]),
  name: z.string().trim().min(1, "Give the tag a name.").max(100),
  aspect: oneOf("pacing", "characters", "world", "magic", "romance", "plot", "prose", "feeling"),
});
export async function addTerm(supabase: SupabaseClient, raw: unknown): Promise<Result> {
  const input = parse(TermSchema, raw);
  if (!input.ok) return input;
  const t = input.value;
  const { error } = await supabase
    .from("book_terms")
    .upsert({ kind: t.kind, name: t.name, name_key: nameKey(t.name), aspect: t.aspect }, { onConflict: "owner_id,kind,name_key", ignoreDuplicates: true });
  return refused(error) ?? ok(undefined);
}
export async function editTerm(supabase: SupabaseClient, termId: string, name: string, aspect: string | null): Promise<Result> {
  if (!isId(termId)) return bad("That tag doesn’t exist.");
  if (name.length > 100) return bad("That name is too long.");
  const { data, error } = await supabase.rpc("shelf_rename_term", { p_term: termId, p_name: name });
  const stop = refused(error);
  if (stop) return stop;
  const saved = await supabase.from("book_terms").update({ aspect: aspect || null }).eq("id", data as string);
  return refused(saved.error) ?? ok(undefined);
}
export async function deleteTerm(supabase: SupabaseClient, termId: string): Promise<Result> {
  if (!isId(termId)) return bad("That tag doesn’t exist.");
  const { error } = await supabase.from("book_terms").delete().eq("id", termId);
  return refused(error) ?? ok(undefined);
}

// ---------------------------------------------------------------------------
// Covers
// ---------------------------------------------------------------------------

const MAX_COVER = 4 * 1024 * 1024;

/** The image type its first bytes say it is, whatever the browser or server claimed. */
export function sniffImage(bytes: Uint8Array): { type: string; ext: string } | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return { type: "image/jpeg", ext: "jpg" };
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { type: "image/png", ext: "png" };
  if (starts(0x47, 0x49, 0x46, 0x38)) return { type: "image/gif", ext: "gif" };
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return { type: "image/webp", ext: "webp" };
  return null;
}

/** Stores a cover privately, or removes it when bytes is null. manual marks it as the owner's choice. */
export async function setCover(
  supabase: SupabaseClient,
  ownerId: string,
  kind: "book" | "series",
  recordId: string,
  bytes: ArrayBuffer | null,
  { manual = true } = {},
): Promise<Result> {
  if (!isId(recordId)) return bad("Choose a book first.");
  const table = kind === "book" ? "books" : "series";
  const { data, error } = await supabase.from(table).select(kind === "book" ? "cover_path, manual_fields" : "cover_path").eq("id", recordId).maybeSingle();
  check("read the cover", error);
  const row = data as unknown as { cover_path: string | null; manual_fields?: string[] } | null;
  if (!row) return bad("That isn’t on your shelf any more.");
  let path: string | null = null;
  if (bytes) {
    const data = new Uint8Array(bytes);
    if (!data.length || data.length > MAX_COVER) return bad("Covers can be up to 4 MB.");
    const image = sniffImage(data);
    if (!image) return bad("That isn’t a JPEG, PNG, WebP or GIF image.");
    const hash = createHash("sha256").update(data).digest("hex").slice(0, 16);
    path = `${ownerId}/${table}/${recordId}/${hash}.${image.ext}`;
    const up = await supabase.storage.from(COVERS).upload(path, data, { contentType: image.type, upsert: true });
    check("store the cover", up.error);
  }
  const change: Record<string, unknown> = { cover_path: path };
  if (kind === "book" && manual) change.manual_fields = [...new Set([...(row.manual_fields ?? []), "cover"])];
  const saved = await supabase.from(table).update(change).eq("id", recordId);
  check("save the cover", saved.error);
  if (row.cover_path && row.cover_path !== path) await supabase.storage.from(COVERS).remove([row.cover_path]);
  return ok(undefined);
}
