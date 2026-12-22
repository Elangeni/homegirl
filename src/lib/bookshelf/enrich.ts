/**
 * Fills a book's details from its source. Fields the owner set are never touched, a title
 * or author is never changed, and nothing personal (readings, tags on readings, notes) is
 * within reach of this code.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { check, loadBook, type BookDetail } from "./data";
import { matchKey } from "./model";
import { bookDetails, fetchCover, searchBooks, type Details, type Match } from "./providers";
import { bad, ok, setCover, type Result } from "./write";

/** What a refresh would change: blank or source-supplied fields only, never the owner's. */
export function refreshPayload(book: Pick<BookDetail, "subtitle" | "description" | "isbn" | "published" | "pageCount" | "genres" | "subgenres" | "tropes" | "series" | "links" | "manualFields">, d: Details) {
  const mine = new Set(book.manualFields);
  const p: Record<string, unknown> = {};
  const fill = (field: string, column: string, now: unknown, next: unknown) => {
    if (!mine.has(field) && next != null && next !== now) p[column] = next;
  };
  fill("subtitle", "subtitle", book.subtitle, d.subtitle);
  fill("description", "description", book.description, d.description);
  fill("isbn", "isbn", book.isbn, d.isbn);
  fill("published", "published", book.published, d.published);
  fill("pageCount", "page_count", book.pageCount, d.pageCount);
  // Categories are only filled when there are none, so a refresh can't pile on.
  const terms: Record<string, string[]> = {};
  if (!mine.has("genres") && !book.genres.length && d.genres.length) {
    terms.genre = d.genres;
    p.primary_genre = d.genres[0];
  }
  if (!mine.has("subgenres") && !book.subgenres.length && d.subgenres.length) terms.subgenre = d.subgenres;
  if (!mine.has("tropes") && !book.tropes.length && d.tropes.length) terms.trope = d.tropes;
  if (Object.keys(terms).length) p.terms = terms;
  if (!mine.has("series") && !book.series.length && d.series) p.series = [d.series];
  if (!book.links.some((l) => l.url === d.link.url)) p.links = [...book.links, d.link].slice(0, 20);
  return p;
}

/** The one result that's certainly this book, or null: same title and author, and only one such. */
export function confidentMatch(title: string, author: string | undefined, matches: Match[]): Match | null {
  if (!author) return null;
  const key = matchKey(title, author);
  const same = matches.filter((m) => m.authors.some((a) => matchKey(m.title, a) === key));
  return same.length === 1 ? same[0] : null;
}

export type Refreshed = { changed: string[]; matched: boolean };

export async function refreshBook(supabase: SupabaseClient, ownerId: string, bookId: string, chosen?: Match): Promise<Result<Refreshed>> {
  const book = await loadBook(supabase, bookId);
  if (!book) return bad("That book isn’t on your shelf any more.");
  let match: Match | null = chosen ?? null;
  if (!match && book.provider && book.providerKey && (book.provider === "openlibrary" || book.provider === "google"))
    match = { provider: book.provider, key: book.providerKey, title: book.title, subtitle: null, authors: book.authors, published: null, pageCount: null, cover: null };
  if (!match || (!chosen && match.provider === "openlibrary" && !match.editionKey)) {
    const found = await searchBooks(supabase, book.isbn ?? `${book.title} ${book.authors[0] ?? ""}`);
    match = found.find((m) => m.key === match?.key) ?? match ?? (book.isbn && found.length === 1 ? found[0] : confidentMatch(book.title, book.authors[0], found));
  }
  const now = new Date().toISOString();
  if (!match) {
    const { error } = await supabase.rpc("shelf_save_book", { p: { id: bookId, refreshed_at: now } });
    check("save the book", error);
    return ok({ changed: [], matched: false });
  }
  const details = await bookDetails(supabase, match);
  const payload = refreshPayload(book, details);
  const { error } = await supabase.rpc("shelf_save_book", { p: { id: bookId, ...payload, provider: match.provider, provider_key: match.key, refreshed_at: now } });
  check("save the book", error);
  const changed = Object.keys(payload).filter((k) => k !== "links" && k !== "primary_genre");
  if (!book.manualFields.includes("cover") && !book.cover && details.cover) {
    const bytes = await fetchCover(details.cover);
    if (bytes && (await setCover(supabase, ownerId, "book", bookId, bytes, { manual: false })).ok) changed.push("cover");
  }
  return ok({ changed, matched: true });
}
