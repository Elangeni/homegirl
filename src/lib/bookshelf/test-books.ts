/** Builders for unit tests only. Nothing here is ever loaded into the app or a database. */
import { matchKey, type Access, type Reading, type ShelfBook } from "./model";
import type { Series, SeriesEntry, Subscription } from "./data";

let n = 0;
const id = (kind: string) => `${kind}-${++n}`;

export const reading = (r: Partial<Reading> = {}): Reading => ({
  id: id("reading"), status: "finished", startedOn: null, endedOn: null, progress: null, progressUnit: null, rating: null, format: null, source: null,
  subscriptionId: null, dnfWhere: null, dnfFeeling: null, dnfRevisit: null, positive: [], negative: [], dnfReasons: [], createdAt: "2026-01-01T00:00:00Z", ...r,
});

export const access = (a: Partial<Access> = {}): Access => ({
  id: id("access"), kind: "physical", format: null, provider: null, subscriptionId: null, borrowedOn: null, dueOn: null, returnedOn: null, renewals: 0, notes: null, ...a,
});

export const book = (title: string, b: Partial<ShelfBook> = {}): ShelfBook => ({
  id: id("book"), title, subtitle: null, isbn: null, published: null, pageCount: null, cover: null, provider: null, providerKey: null,
  matchKey: matchKey(title, b.authors?.[0] ?? "Test Author"), addedAt: "2026-01-01T00:00:00Z", authors: ["Test Author"], primaryGenre: b.genres?.[0] ?? null,
  genres: [], subgenres: [], tropes: [], moods: [], tbr: null, series: [], readings: [], access: [], ...b,
});

export const entry = (e: Partial<SeriesEntry> = {}): SeriesEntry => ({ id: id("entry"), bookId: null, title: null, number: null, kind: "main", releaseDate: null, origin: "manual", ...e });
export const series = (entries: SeriesEntry[], s: Partial<Series> = {}): Series => ({ id: id("series"), name: "Test Series", description: null, cover: null, authors: [], publication: "unknown", statusChoice: null, notes: null, entries, ...s });

export const subscription = (s: Partial<Subscription> = {}): Subscription => ({ id: id("sub"), name: "Test Reads", startedOn: "2026-01-31", billingMonths: 1, currency: "USD", renewsOn: null, canceledOn: null, notes: null, prices: [], ...s });
