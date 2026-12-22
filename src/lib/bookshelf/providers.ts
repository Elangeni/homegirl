/**
 * Public book data. Open Library is the main source: no key, no cost, open data.
 * Google Books joins in only when GOOGLE_BOOKS_API_KEY is set (its keyless quota is
 * shared and usually used up). Wikidata supplies series order and release dates.
 *
 * Everything here is a suggestion for the owner to accept. Requests are cached per
 * account and paced; when a service is down, the app says so and carries on.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { isPartialDate, matchKey, normalizeIsbn } from "./model";
import { genresFrom } from "./subjects";

const USER_AGENT = "Homegirl-Bookshelf/1.0 (personal reading library)";
const TIMEOUT_MS = 12_000;
/** Open Library asks unidentified clients to stay near one request a second. */
const GAP_MS: Record<string, number> = { "openlibrary.org": 1000, "query.wikidata.org": 1000, "www.wikidata.org": 500 };
const MAX_LOOKUPS_PER_MINUTE = 40;

export class ProviderError extends Error {
  constructor(message = "The book service isn’t answering right now. Try again in a minute, or enter the details yourself.") {
    super(message);
  }
}

const nextSlot = new Map<string, number>();
export async function fetchJson(url: string, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  const host = new URL(url).host;
  const at = Math.max(Date.now(), nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + (GAP_MS[host] ?? 0));
  if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()));
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new ProviderError();
  }
  if (response.status === 404) return null;
  if (response.status === 429) throw new ProviderError("The book service is asking us to slow down. Try again in a few minutes.");
  if (!response.ok) throw new ProviderError();
  try {
    return await response.json();
  } catch {
    throw new ProviderError();
  }
}

const DAY = 86_400_000;

/** A stored answer while it's fresh; otherwise asks again. If asking fails, an old answer beats none. */
export async function cached<T>(supabase: SupabaseClient, key: string, maxAgeMs: number, ask: () => Promise<T>): Promise<T> {
  const k = key.slice(0, 600);
  const { data } = await supabase.from("book_lookups").select("payload, fetched_at").eq("lookup_key", k).maybeSingle();
  if (data && Date.now() - Date.parse(data.fetched_at) < maxAgeMs) return data.payload as T;
  const { count } = await supabase
    .from("book_lookups")
    .select("lookup_key", { count: "exact", head: true })
    .gte("fetched_at", new Date(Date.now() - 60_000).toISOString());
  try {
    if ((count ?? 0) >= MAX_LOOKUPS_PER_MINUTE) throw new ProviderError("That’s a lot of lookups at once. Give it a minute.");
    const payload = await ask();
    await supabase.from("book_lookups").upsert({ lookup_key: k, payload, fetched_at: new Date().toISOString() }, { onConflict: "owner_id,lookup_key" });
    await supabase.from("book_lookups").delete().lt("fetched_at", new Date(Date.now() - 60 * DAY).toISOString());
    return payload;
  } catch (error) {
    if (data) return data.payload as T;
    throw error;
  }
}

export type Match = {
  provider: "openlibrary" | "google";
  key: string;
  title: string;
  subtitle: string | null;
  authors: string[];
  published: string | null;
  pageCount: number | null;
  cover: string | null;
  editionKey?: string | null;
};
/** A search result coming back from the browser. Keys and cover addresses are checked again where they're used. */
export const MatchSchema = z.object({
  provider: z.enum(["openlibrary", "google"]),
  key: z.string().max(200),
  title: z.string().max(1000),
  subtitle: z.string().max(1000).nullable(),
  authors: z.array(z.string().max(300)).max(10),
  published: z.string().max(20).nullable(),
  pageCount: z.number().nullable(),
  cover: z.string().max(1000).nullable(),
  editionKey: z.string().max(100).nullish(),
});
export type Details = Match & {
  isbn: string | null;
  description: string | null;
  genres: string[];
  subgenres: string[];
  tropes: string[];
  series: { name: string; number: number | null } | null;
  link: { label: string; url: string };
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const int = (v: unknown): number | null => (typeof v === "number" && v > 0 && v < 100_000 ? Math.round(v) : null);

export const openLibraryCover = (id: unknown, size: "M" | "L" = "M") =>
  typeof id === "number" && id > 0 ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg` : null;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Reads the ways catalogs write dates; anything unclear becomes just its year, or nothing. */
export function catalogDate(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  if (isPartialDate(s)) return s;
  const two = (n: number | string) => String(n).padStart(2, "0");
  let m = /^([a-z]{3})[a-z]*\.?\s+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(\d{4})$/i.exec(s);
  if (m && MONTHS.includes(m[1].toLowerCase())) {
    const d = `${m[3]}-${two(MONTHS.indexOf(m[1].toLowerCase()) + 1)}${m[2] ? `-${two(m[2])}` : ""}`;
    if (isPartialDate(d)) return d;
  }
  m = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})$/i.exec(s);
  if (m && MONTHS.includes(m[2].toLowerCase())) {
    const d = `${m[3]}-${two(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${two(m[1])}`;
    if (isPartialDate(d)) return d;
  }
  return /(?<!\d)(?:1[4-9]\d\d|20\d\d)(?!\d)/.exec(s)?.[0] ?? null;
}

/** "The Broken Earth, #1", "Discworld ; 5", "Dune (2)" → name and number. */
export function parseSeries(value: string | null): { name: string; number: number | null } | null {
  if (!value) return null;
  const m = /^(.*?)[\s,;:(#-]*(?:book|bk\.?|vol\.?|volume|no\.?|#)?\s*(\d{1,3}(?:\.\d{1,2})?)\)?\s*$/i.exec(value.trim());
  const name = (m ? m[1] : value).replace(/[\s,;:(#-]+$/, "").trim();
  return name ? { name, number: m ? Number(m[2]) : null } : null;
}

const SEARCH_FIELDS = "key,title,subtitle,author_name,cover_i,cover_edition_key,first_publish_year,number_of_pages_median";
export function toMatch(doc: unknown): Match | null {
  const d = obj(doc);
  const key = str(d.key);
  const title = str(d.title);
  if (!key || !title) return null;
  return {
    provider: "openlibrary",
    key,
    title,
    subtitle: str(d.subtitle),
    authors: [...new Set(strs(d.author_name))].slice(0, 5),
    published: typeof d.first_publish_year === "number" && d.first_publish_year > 0 ? String(d.first_publish_year).padStart(4, "0") : null,
    pageCount: int(d.number_of_pages_median),
    cover: openLibraryCover(d.cover_i),
    editionKey: str(d.cover_edition_key),
  };
}

function googleMatch(item: unknown): (Match & { info: Json }) | null {
  const info = obj(obj(item).volumeInfo);
  const key = str(obj(item).id);
  const title = str(info.title);
  if (!key || !title) return null;
  const image = str(obj(info.imageLinks).thumbnail)?.replace(/^http:/, "https:").replace(/&edge=curl/, "") ?? null;
  return { provider: "google", key, title, subtitle: str(info.subtitle), authors: [...new Set(strs(info.authors))].slice(0, 5), published: catalogDate(info.publishedDate), pageCount: int(info.pageCount), cover: image, info };
}
const googleKey = () => process.env.GOOGLE_BOOKS_API_KEY?.trim() || null;

/** Books matching a title, author or ISBN, best first, each work once. */
export async function searchBooks(supabase: SupabaseClient, query: string, fetchImpl: typeof fetch = fetch): Promise<Match[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 200);
  if (q.length < 2) return [];
  const isbn = normalizeIsbn(q);
  return cached(supabase, `search:${googleKey() ? "g:" : ""}${isbn ?? q.toLowerCase()}`, DAY, async () => {
    const google = googleKey();
    const [ol, gb] = await Promise.allSettled([
      fetchJson(`https://openlibrary.org/search.json?${new URLSearchParams({ ...(isbn ? { isbn } : { q }), limit: "15", fields: SEARCH_FIELDS })}`, fetchImpl),
      google
        ? fetchJson(`https://www.googleapis.com/books/v1/volumes?${new URLSearchParams({ q: isbn ? `isbn:${isbn}` : q, maxResults: "10", printType: "books", key: google })}`, fetchImpl)
        : Promise.resolve(null),
    ]);
    if (ol.status === "rejected" && (gb.status === "rejected" || !google)) throw ol.reason;
    const matches = [
      ...(ol.status === "fulfilled" ? ((obj(ol.value).docs as unknown[]) ?? []).map(toMatch) : []),
      ...(gb.status === "fulfilled" ? ((obj(gb.value).items as unknown[]) ?? []).map(googleMatch) : []),
    ];
    const seen = new Set<string>();
    return matches.flatMap((m) => {
      if (!m) return [];
      const k = matchKey(m.title, m.authors[0]);
      if (seen.has(k)) return [];
      seen.add(k);
      const { provider, key, title, subtitle, authors, published, pageCount, cover } = m;
      return [{ provider, key, title, subtitle, authors, published, pageCount, cover, editionKey: "editionKey" in m ? m.editionKey : null }];
    });
  });
}

/** Open Library writes descriptions in Markdown. Keep the words, drop the emphasis marks and link targets. */
export const unmark = (text: string) =>
  text
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")
    .replace(/(\*{1,3})(?=\S)([^*\n]*?\S)\1/g, "$2")
    .replace(/(\*{1,3})(?=\S)([^*\n]*?\S)\1/g, "$2");
const description = (v: unknown) => {
  const text = str(typeof v === "string" ? v : obj(v).value)?.replace(/\r\n/g, "\n").split(/\n-{3,}/)[0].trim();
  return text ? unmark(text) : null;
};
const plain = (html: string | null) =>
  html?.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim() || null;

const WORK = /^\/works\/OL\d+W$/;
const EDITION = /^OL\d+M$/;

/** Everything the source states about one search result. Blank where it says nothing. */
export async function bookDetails(supabase: SupabaseClient, match: Match, fetchImpl: typeof fetch = fetch): Promise<Details> {
  if (match.provider === "google") {
    const google = googleKey();
    if (!/^[\w-]{6,40}$/.test(match.key) || !google) throw new ProviderError();
    return cached(supabase, `details:google:${match.key}`, 30 * DAY, async () => {
      const m = googleMatch(await fetchJson(`https://www.googleapis.com/books/v1/volumes/${match.key}?key=${google}`, fetchImpl));
      if (!m) throw new ProviderError();
      const { info, ...rest } = m;
      const ids = Array.isArray(info.industryIdentifiers) ? info.industryIdentifiers.map((i) => str(obj(i).identifier)) : [];
      return {
        ...rest,
        isbn: ids.map(normalizeIsbn).find(Boolean) ?? null,
        description: plain(str(info.description)),
        ...genresFrom(strs(info.categories).flatMap((c) => c.split(" / "))),
        series: null,
        link: { label: "Google Books", url: `https://books.google.com/books?id=${m.key}` },
      };
    });
  }
  if (!WORK.test(match.key)) throw new ProviderError();
  return cached(supabase, `details:openlibrary:${match.key}`, 30 * DAY, async () => {
    const work = obj(await fetchJson(`https://openlibrary.org${match.key}.json`, fetchImpl));
    // The edition only adds an ISBN, a page count and a date, so a failure there isn't one here.
    const edition = match.editionKey && EDITION.test(match.editionKey) ? obj(await fetchJson(`https://openlibrary.org/books/${match.editionKey}.json`, fetchImpl).catch(() => null)) : {};
    const covers = Array.isArray(work.covers) ? work.covers.find((c) => typeof c === "number" && c > 0) : null;
    return {
      ...match,
      title: str(work.title) ?? match.title,
      subtitle: str(work.subtitle) ?? match.subtitle ?? str(edition.subtitle),
      published: catalogDate(work.first_publish_date) ?? match.published ?? catalogDate(edition.publish_date),
      pageCount: int(edition.number_of_pages) ?? match.pageCount,
      cover: match.cover ?? openLibraryCover(covers),
      isbn: [...strs(edition.isbn_13), ...strs(edition.isbn_10)].map(normalizeIsbn).find(Boolean) ?? null,
      description: description(work.description) ?? description(edition.description),
      ...genresFrom(strs(work.subjects)),
      series: parseSeries(strs(edition.series)[0] ?? null),
      link: { label: "Open Library", url: `https://openlibrary.org${match.key}` },
    };
  });
}

const COVER_HOSTS = /^(covers\.openlibrary\.org|books\.google\.com|books\.googleusercontent\.com)$/;
const COVER_REDIRECTS = /(^|\.)(openlibrary\.org|archive\.org|google\.com|googleusercontent\.com)$/;

/** Downloads a cover from a known source only, following its redirects one checked step at a time. */
export async function fetchCover(url: string, fetchImpl: typeof fetch = fetch): Promise<ArrayBuffer | null> {
  if (!URL.canParse(url)) return null;
  let at = new URL(url);
  if (at.protocol !== "https:" || !COVER_HOSTS.test(at.host)) return null;
  if (at.host === "covers.openlibrary.org") at = new URL(at.pathname.replace(/-[SM]\.jpg$/, "-L.jpg") + "?default=false", at.origin);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const r = await fetchImpl(at, { headers: { "User-Agent": USER_AGENT, Accept: "image/*" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
      const next = r.headers.get("location");
      if (r.status >= 300 && r.status < 400 && next) {
        at = new URL(next, at);
        if (at.protocol === "http:") at.protocol = "https:";
        if (at.protocol !== "https:" || !COVER_REDIRECTS.test(at.host)) return null;
        continue;
      }
      if (!r.ok || Number(r.headers.get("content-length") ?? 0) > 4 * 1024 * 1024) return null;
      const bytes = await r.arrayBuffer();
      // Open Library answers a missing cover with a 1×1 image.
      return bytes.byteLength > 1000 ? bytes : null;
    }
  } catch {
    // No cover is fine; the book keeps its plain one.
  }
  return null;
}

// ---------------------------------------------------------------------------
// Series, from Wikidata
// ---------------------------------------------------------------------------

export type SeriesCandidate = { id: string; name: string; about: string };
export type Installment = { title: string; number: number | null; releaseDate: string | null; url: string };

export async function searchSeries(supabase: SupabaseClient, name: string, fetchImpl: typeof fetch = fetch): Promise<SeriesCandidate[]> {
  return cached(supabase, `series:search:${name.toLowerCase()}`, 7 * DAY, async () => {
    const p = new URLSearchParams({ action: "wbsearchentities", search: name, language: "en", uselang: "en", type: "item", limit: "8", format: "json" });
    const found = (obj(await fetchJson(`https://www.wikidata.org/w/api.php?${p}`, fetchImpl)).search as unknown[]) ?? [];
    return found
      .map((f) => ({ id: str(obj(f).id) ?? "", name: str(obj(f).label) ?? "", about: str(obj(f).description) ?? "" }))
      .filter((c) => /^Q\d+$/.test(c.id) && /series|trilogy|saga|cycle|novels|books|duology|quartet|sequence/i.test(`${c.name} ${c.about}`) && !/television|TV |film|video game|episode/i.test(c.about));
  });
}

/** Installments as Wikidata lists them. It can be incomplete, so nothing is assumed from what's missing. */
export async function seriesInstallments(supabase: SupabaseClient, id: string, fetchImpl: typeof fetch = fetch): Promise<Installment[]> {
  if (!/^Q\d+$/.test(id)) return [];
  return cached(supabase, `series:items:${id}`, 7 * DAY, async () => {
    const query = `SELECT ?b ?bLabel ?ord ?date ?precision WHERE { ?b p:P179 ?s . ?s ps:P179 wd:${id} . OPTIONAL { ?s pq:P1545 ?ord } OPTIONAL { ?b p:P577/psv:P577 [ wikibase:timeValue ?date ; wikibase:timePrecision ?precision ] } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } } LIMIT 300`;
    const rows = (obj(obj(await fetchJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`, fetchImpl)).results).bindings as unknown[]) ?? [];
    return toInstallments(rows);
  });
}

export function toInstallments(rows: unknown[]): Installment[] {
  const byUrl = new Map<string, Installment>();
  const value = (row: unknown, k: string) => str(obj(obj(row)[k]).value);
  for (const row of rows) {
    const url = value(row, "b");
    const title = value(row, "bLabel");
    // An item with no English name comes back as its own id.
    if (!url || !title || /^Q\d+$/.test(title)) continue;
    const ord = Number(value(row, "ord") ?? NaN);
    const precision = Number(value(row, "precision") ?? 0);
    const date = precision >= 9 ? (value(row, "date")?.slice(0, precision >= 11 ? 10 : precision === 10 ? 7 : 4) ?? null) : null;
    const releaseDate = date && isPartialDate(date) ? date : null;
    const before = byUrl.get(url);
    // Several dates (other countries, reissues): the earliest is the release.
    if (!before || (releaseDate && (!before.releaseDate || releaseDate < before.releaseDate)))
      byUrl.set(url, { title, number: Number.isFinite(ord) ? ord : null, releaseDate: releaseDate ?? before?.releaseDate ?? null, url: url.replace("http://", "https://") });
  }
  return [...byUrl.values()].sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || (a.releaseDate ?? "9").localeCompare(b.releaseDate ?? "9"));
}
