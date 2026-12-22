/** Reads for The Bookshelf. Takes the signed-in owner's client, so row-level security applies throughout. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Access, Aspect, InstallmentKind, Reading, ShelfBook, Term, TermKind } from "./model";

export const COVERS = "book-covers";
const PAGE = 1000;

export type DbError = { message: string; code?: string } | null;
export function check(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

/** Reads every page of a query; the API returns at most 1000 rows at a time. */
export async function readAll<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: DbError }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    check(`read ${what}`, error);
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < PAGE) return rows;
  }
}

const READING =
  "id, status, started_on, ended_on, progress, progress_unit, rating, format, source, subscription_id, dnf_where, dnf_feeling, dnf_revisit, created_at, reading_term_links(book_terms(kind, name))";
const ACCESS = "id, kind, format, provider, subscription_id, borrowed_on, due_on, returned_on, renewals, notes";
const bookColumns = (words: boolean) =>
  `id, title, subtitle, isbn, published, page_count, cover_path, provider, provider_key, match_key, created_at,
   book_authors(position, authors(name)),
   book_term_links(is_primary, book_terms(kind, name)),
   tbr_entries(position),
   series_entries(number, kind, series(id, name)),
   readings(${READING}${words ? ", review, notes" : ""}),
   book_access(${ACCESS})`;

/* eslint-disable @typescript-eslint/no-explicit-any -- rows arrive untyped from PostgREST and are shaped here, once */
export const one = (v: any) => (Array.isArray(v) ? v[0] : v) ?? null;

export function toReading(r: any): Reading {
  const terms = (r.reading_term_links ?? []).map((l: any) => l.book_terms).filter(Boolean);
  const names = (kind: TermKind) => terms.filter((t: any) => t.kind === kind).map((t: any) => t.name as string).sort();
  return {
    id: r.id,
    status: r.status,
    startedOn: r.started_on,
    endedOn: r.ended_on,
    progress: r.progress,
    progressUnit: r.progress_unit,
    rating: r.rating === null ? null : Number(r.rating),
    format: r.format,
    source: r.source,
    subscriptionId: r.subscription_id,
    dnfWhere: r.dnf_where,
    dnfFeeling: r.dnf_feeling,
    dnfRevisit: r.dnf_revisit,
    positive: names("positive"),
    negative: names("negative"),
    dnfReasons: names("dnf_reason"),
    createdAt: r.created_at,
    ...("review" in r ? { review: r.review, notes: r.notes } : {}),
  };
}

export function toAccess(a: any): Access {
  return {
    id: a.id,
    kind: a.kind,
    format: a.format,
    provider: a.provider,
    subscriptionId: a.subscription_id,
    borrowedOn: a.borrowed_on,
    dueOn: a.due_on,
    returnedOn: a.returned_on,
    renewals: a.renewals,
    notes: a.notes,
  };
}

/** Covers are served by the app; the file's own hash in the address keeps caches honest. */
export const coverUrl = (kind: "book" | "series", id: string, path: string | null) =>
  path ? `/bookshelf/cover/${kind}/${id}?v=${path.split("/").pop()?.replace(/\W/g, "")}` : null;

export function toBook(b: any): ShelfBook {
  const links = (b.book_term_links ?? []).filter((l: any) => l.book_terms);
  const names = (kind: TermKind) => links.filter((l: any) => l.book_terms.kind === kind).map((l: any) => l.book_terms.name as string).sort();
  const primary = links.find((l: any) => l.is_primary)?.book_terms.name ?? null;
  const genres = names("genre");
  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle,
    isbn: b.isbn,
    published: b.published,
    pageCount: b.page_count,
    cover: coverUrl("book", b.id, b.cover_path),
    provider: b.provider,
    providerKey: b.provider_key,
    matchKey: b.match_key,
    addedAt: b.created_at,
    authors: (b.book_authors ?? [])
      .sort((x: any, y: any) => x.position - y.position)
      .map((x: any) => x.authors?.name)
      .filter(Boolean),
    primaryGenre: primary,
    genres: primary ? [primary, ...genres.filter((g: string) => g !== primary)] : genres,
    subgenres: names("subgenre"),
    tropes: names("trope"),
    moods: names("mood"),
    tbr: one(b.tbr_entries)?.position ?? null,
    series: (b.series_entries ?? [])
      .filter((e: any) => e.series)
      .map((e: any) => ({ id: e.series.id, name: e.series.name, number: e.number === null ? null : Number(e.number), kind: e.kind })),
    readings: (b.readings ?? []).map(toReading),
    access: (b.book_access ?? []).map(toAccess),
  };
}

/** The whole shelf. A personal library is small enough to filter and count in memory. */
export async function loadShelf(supabase: SupabaseClient, { words = false } = {}): Promise<ShelfBook[]> {
  const rows = await readAll<any>("your books", (from, to) =>
    supabase.from("books").select(bookColumns(words)).order("id").range(from, to),
  );
  return rows.map(toBook);
}

export async function loadTerms(supabase: SupabaseClient): Promise<Term[]> {
  return readAll<{ id: string; kind: TermKind; name: string; aspect: Aspect | null }>("your tags", (from, to) =>
    supabase.from("book_terms").select("id, kind, name, aspect").order("name").order("id").range(from, to),
  );
}

export type Quote = { id: string; readingId: string | null; body: string; location: string | null };
export type Hold = {
  id: string;
  bookId: string;
  library: string | null;
  format: ShelfBook["readings"][number]["format"];
  placedOn: string | null;
  estimatedOn: string | null;
  claimBy: string | null;
  status: "waiting" | "ready" | "claimed" | "canceled" | "expired";
  notes: string | null;
};
export type BookDetail = ShelfBook & {
  description: string | null;
  links: { label: string; url: string }[];
  manualFields: string[];
  refreshedAt: string | null;
  quotes: Quote[];
  holds: Hold[];
  clubs: { selectionId: string; clubId: string; clubName: string; state: "upcoming" | "current" | "past" }[];
};

const HOLD = "id, book_id, library, format, placed_on, estimated_on, claim_by, status, notes";
export function toHold(h: any): Hold {
  return {
    id: h.id,
    bookId: h.book_id,
    library: h.library,
    format: h.format,
    placedOn: h.placed_on,
    estimatedOn: h.estimated_on,
    claimBy: h.claim_by,
    status: h.status,
    notes: h.notes,
  };
}

export const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export async function loadBook(supabase: SupabaseClient, id: string): Promise<BookDetail | null> {
  if (!isId(id)) return null;
  const { data, error } = await supabase
    .from("books")
    .select(
      `${bookColumns(true)}, description, links, manual_fields, refreshed_at,
       book_quotes(id, reading_id, body, location, created_at),
       book_holds(${HOLD}, created_at),
       club_selections(id, state, book_clubs(id, name))`,
    )
    .eq("id", id)
    .maybeSingle();
  check("read the book", error);
  if (!data) return null;
  const b = data as any;
  const byDate = (x: any, y: any) => x.created_at.localeCompare(y.created_at);
  return {
    ...toBook(b),
    description: b.description,
    links: b.links ?? [],
    manualFields: b.manual_fields ?? [],
    refreshedAt: b.refreshed_at,
    quotes: (b.book_quotes ?? []).sort(byDate).map((q: any) => ({ id: q.id, readingId: q.reading_id, body: q.body, location: q.location })),
    holds: (b.book_holds ?? []).sort(byDate).map(toHold),
    clubs: (b.club_selections ?? [])
      .filter((s: any) => s.book_clubs)
      .map((s: any) => ({ selectionId: s.id, clubId: s.book_clubs.id, clubName: s.book_clubs.name, state: s.state })),
  };
}

export async function loadHolds(supabase: SupabaseClient): Promise<Hold[]> {
  const rows = await readAll<any>("your holds", (from, to) => supabase.from("book_holds").select(HOLD).order("id").range(from, to));
  return rows.map(toHold);
}

export type SeriesEntry = {
  id: string;
  bookId: string | null;
  title: string | null;
  number: number | null;
  kind: InstallmentKind;
  releaseDate: string | null;
  origin: string;
};
export type SeriesStatus = "want_to_start" | "in_progress" | "caught_up" | "completed" | "on_hold" | "abandoned";
export type Series = {
  id: string;
  name: string;
  description: string | null;
  cover: string | null;
  authors: string[];
  publication: "ongoing" | "complete" | "hiatus" | "unknown";
  statusChoice: SeriesStatus | null;
  notes: string | null;
  entries: SeriesEntry[];
};

export async function loadSeries(supabase: SupabaseClient, id?: string): Promise<Series[]> {
  const rows = await readAll<any>("your series", (from, to) => {
    let q = supabase
      .from("series")
      .select(
        "id, name, description, cover_path, publication, status_choice, notes, series_authors(position, authors(name)), series_entries(id, book_id, title, number, kind, release_date, origin)",
      );
    if (id) q = q.eq("id", id);
    return q.order("name").order("id").range(from, to);
  });
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    cover: coverUrl("series", s.id, s.cover_path),
    authors: s.series_authors.sort((a: any, b: any) => a.position - b.position).map((a: any) => a.authors?.name).filter(Boolean),
    publication: s.publication,
    statusChoice: s.status_choice,
    notes: s.notes,
    entries: s.series_entries.map((e: any) => ({
      id: e.id,
      bookId: e.book_id,
      title: e.title,
      number: e.number === null ? null : Number(e.number),
      kind: e.kind,
      releaseDate: e.release_date,
      origin: e.origin,
    })),
  }));
}

export type Price = { id: string; startsOn: string; amount: number; coversMonths: number | null; promotional: boolean };
export type Subscription = {
  id: string;
  name: string;
  startedOn: string;
  billingMonths: number;
  currency: string;
  renewsOn: string | null;
  canceledOn: string | null;
  notes: string | null;
  prices: Price[];
};

export async function loadSubscriptions(supabase: SupabaseClient): Promise<Subscription[]> {
  const { data, error } = await supabase
    .from("reading_subscriptions")
    .select("id, name, started_on, billing_months, currency, renews_on, canceled_on, notes, subscription_prices(id, starts_on, amount, covers_months, promotional)")
    .order("started_on", { ascending: false })
    .order("id");
  check("read your subscriptions", error);
  return (data ?? []).map((s: any) => ({
    id: s.id,
    name: s.name,
    startedOn: s.started_on,
    billingMonths: s.billing_months,
    currency: s.currency,
    renewsOn: s.renews_on,
    canceledOn: s.canceled_on,
    notes: s.notes,
    prices: s.subscription_prices
      .map((p: any) => ({ id: p.id, startsOn: p.starts_on, amount: Number(p.amount), coversMonths: p.covers_months, promotional: p.promotional }))
      .sort((a: Price, b: Price) => a.startsOn.localeCompare(b.startsOn)),
  }));
}

export type ClubNote = { id: string; selectionId: string | null; kind: "question" | "quote" | "thought"; body: string };
export type Meeting = { id: string; selectionId: string | null; meetsOn: string; meetsAt: string | null; link: string | null; location: string | null };
export type Club = {
  id: string;
  name: string;
  description: string | null;
  cadence: string | null;
  archived: boolean;
  selections: { id: string; bookId: string; state: "upcoming" | "current" | "past"; position: number }[];
  meetings: Meeting[];
  notes: ClubNote[];
};

export async function loadClubs(supabase: SupabaseClient, id?: string): Promise<Club[]> {
  let q = supabase
    .from("book_clubs")
    .select(
      "id, name, description, cadence, archived_at, club_selections(id, book_id, state, position, created_at), club_meetings(id, selection_id, meets_on, meets_at, link, location), club_notes(id, selection_id, kind, body, created_at)",
    );
  if (id) q = q.eq("id", id);
  const { data, error } = await q.order("name").order("id");
  check("read your book clubs", error);
  return (data ?? []).map((c: any) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    cadence: c.cadence,
    archived: Boolean(c.archived_at),
    selections: c.club_selections
      .sort((a: any, b: any) => a.position - b.position || a.created_at.localeCompare(b.created_at))
      .map((s: any) => ({ id: s.id, bookId: s.book_id, state: s.state, position: s.position })),
    meetings: c.club_meetings
      .map((m: any) => ({ id: m.id, selectionId: m.selection_id, meetsOn: m.meets_on, meetsAt: m.meets_at?.slice(0, 5) ?? null, link: m.link, location: m.location }))
      .sort((a: Meeting, b: Meeting) => a.meetsOn.localeCompare(b.meetsOn) || (a.meetsAt ?? "").localeCompare(b.meetsAt ?? "")),
    notes: c.club_notes
      .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at))
      .map((n: any) => ({ id: n.id, selectionId: n.selection_id, kind: n.kind, body: n.body })),
  }));
}
