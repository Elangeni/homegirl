/**
 * Searching, filtering and sorting books. Filters live in the address, so links and the
 * back button work; view and sort are also remembered per account.
 * Within one filter, any choice matches; across filters, all must.
 */
import {
  ACCESS_KINDS,
  FORMATS,
  STATES,
  canReadNow,
  dateSpan,
  labelOf,
  latestRating,
  nameKey,
  sortReadings,
  statesOf,
  type ShelfBook,
} from "./model";

export type View = "gallery" | "table";
export type Sort = "added" | "title" | "author" | "rating" | "finished" | "published" | "tbr";
export const SORTS: { value: Exclude<Sort, "tbr">; label: string }[] = [
  { value: "added", label: "Recently added" },
  { value: "finished", label: "Recently finished" },
  { value: "title", label: "Title" },
  { value: "author", label: "Author" },
  { value: "rating", label: "My rating" },
  { value: "published", label: "Newest published" },
];

export const FACETS = [
  { key: "status", label: "Status" },
  { key: "genre", label: "Genre" },
  { key: "subgenre", label: "Subgenre" },
  { key: "trope", label: "Trope or theme" },
  { key: "mood", label: "Mood" },
  { key: "author", label: "Author" },
  { key: "series", label: "Series" },
  { key: "rating", label: "Rating" },
  { key: "format", label: "Format" },
  { key: "source", label: "Source" },
  { key: "available", label: "Availability" },
  { key: "year", label: "Year read" },
] as const;
export type FacetKey = (typeof FACETS)[number]["key"];
export type Filters = Partial<Record<FacetKey, string[]>>;

export type BrowseState = { q: string; view: View; sort: Sort; page: number; filters: Filters };
export type ShelfPrefs = { view?: View; sort?: Exclude<Sort, "tbr"> };
export const SHELF_PREFS_KEY = "bookshelf.library";
export const PAGE_SIZE = 60;

type Params = Record<string, string | string[] | undefined>;
const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);

export function parseBrowse(params: Params, prefs: ShelfPrefs = {}): BrowseState {
  const view = list(params.view)[0] ?? prefs.view;
  const sort = list(params.sort)[0] ?? prefs.sort;
  const filters: Filters = {};
  for (const { key } of FACETS) {
    const values = [...new Set(list(params[key]))].slice(0, 50);
    if (values.length) filters[key] = values;
  }
  return {
    q: (list(params.q)[0] ?? "").slice(0, 200),
    view: view === "table" ? "table" : "gallery",
    sort: SORTS.some((s) => s.value === sort) ? (sort as Sort) : "added",
    page: Math.max(1, Math.floor(Number(list(params.page)[0])) || 1),
    filters,
  };
}

export function browseHref(base: string, state: BrowseState, change: Partial<BrowseState> = {}): string {
  const next = { ...state, page: 1, ...change };
  const p = new URLSearchParams();
  if (next.q) p.set("q", next.q);
  for (const { key } of FACETS) for (const v of next.filters[key] ?? []) p.append(key, v);
  if (next.view !== "gallery") p.set("view", next.view);
  else if ("view" in change) p.set("view", "gallery");
  if (next.sort !== "added") p.set("sort", next.sort);
  else if ("sort" in change) p.set("sort", "added");
  if (next.page > 1) p.set("page", String(next.page));
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

export function toggleFilter(filters: Filters, key: FacetKey, value: string): Filters {
  const now = filters[key] ?? [];
  const values = now.includes(value) ? now.filter((v) => v !== value) : [...now, value];
  const next = { ...filters, [key]: values };
  if (!values.length) delete next[key];
  return next;
}

/** Every year a book was finished or put down; dates without a year don't exist, blank ones are left out. */
const years = (b: ShelfBook) => b.readings.flatMap((r) => (r.endedOn ? [r.endedOn.slice(0, 4)] : []));

/** The values a book has for a filter. holds: books with a hold still open. */
export function facetValues(b: ShelfBook, key: FacetKey, holds: Set<string>): string[] {
  switch (key) {
    case "status":
      return statesOf(b).size ? [...statesOf(b)] : ["none"];
    case "genre":
      return b.genres;
    case "subgenre":
      return b.subgenres;
    case "trope":
      return b.tropes;
    case "mood":
      return b.moods;
    case "author":
      return b.authors;
    case "series":
      return b.series.map((s) => s.name);
    case "rating": {
      const r = latestRating(b);
      return r === null ? ["unrated"] : [String(r)];
    }
    case "format":
      return [...b.readings, ...b.access].flatMap((x) => (x.format ? [x.format as string] : []));
    case "source":
      return [...b.readings.flatMap((r) => (r.source ? [r.source as string] : [])), ...b.access.map((a) => a.kind as string)];
    case "available":
      return canReadNow(b) ? ["now"] : holds.has(b.id) ? ["hold"] : ["not_yet"];
    case "year":
      return years(b);
  }
}

export function valueLabel(key: FacetKey, value: string): string {
  if (key === "status") return value === "none" ? "Just on the shelf" : labelOf(STATES, value);
  if (key === "format") return labelOf(FORMATS, value);
  if (key === "source") return labelOf(ACCESS_KINDS, value);
  if (key === "rating") return value === "unrated" ? "Not rated" : `${value} stars`;
  if (key === "available") return { now: "Ready to read now", hold: "On hold", not_yet: "Not yet" }[value] ?? value;
  return value;
}

export function matchesFilters(b: ShelfBook, filters: Filters, holds: Set<string>, except?: FacetKey): boolean {
  return FACETS.every(({ key }) => {
    const wanted = filters[key];
    if (!wanted?.length || key === except) return true;
    const has = facetValues(b, key, holds);
    return wanted.some((w) => has.includes(w));
  });
}

export function matchesText(b: ShelfBook, q: string): boolean {
  const words = nameKey(q).split(" ").filter(Boolean);
  if (!words.length) return true;
  const text = nameKey([b.title, b.subtitle, ...b.authors, ...b.series.map((s) => s.name), ...b.genres, ...b.subgenres, ...b.tropes].filter(Boolean).join(" "));
  const isbn = q.replace(/[^0-9]/g, "");
  return words.every((w) => text.includes(w)) || (isbn.length >= 10 && b.isbn === isbn);
}

const lastFinished = (b: ShelfBook) => {
  const r = sortReadings(b.readings.filter((x) => x.status === "finished"))[0];
  return r ? (r.endedOn ? dateSpan(r.endedOn).to : "0") : "";
};
const byTitle = (a: ShelfBook, b: ShelfBook) =>
  a.title.replace(/^(the|an?)\s+/i, "").localeCompare(b.title.replace(/^(the|an?)\s+/i, "")) || a.id.localeCompare(b.id);
const surname = (b: ShelfBook) => b.authors[0]?.split(" ").at(-1) ?? "￿";

export function sortBooks(books: ShelfBook[], sort: Sort): ShelfBook[] {
  const by: Record<Sort, (a: ShelfBook, b: ShelfBook) => number> = {
    added: (a, b) => b.addedAt.localeCompare(a.addedAt),
    title: byTitle,
    author: (a, b) => surname(a).localeCompare(surname(b)),
    rating: (a, b) => (latestRating(b) ?? -1) - (latestRating(a) ?? -1),
    finished: (a, b) => lastFinished(b).localeCompare(lastFinished(a)),
    published: (a, b) => (b.published ?? "").localeCompare(a.published ?? ""),
    tbr: (a, b) => (a.tbr ?? Infinity) - (b.tbr ?? Infinity),
  };
  return [...books].sort((a, b) => by[sort](a, b) || byTitle(a, b));
}

export type Facet = { key: FacetKey; label: string; options: { value: string; label: string; count: number }[] };

/** Choices for each filter, counted against everything else that's selected. */
export function facets(books: ShelfBook[], filters: Filters, holds: Set<string>, keys: readonly FacetKey[] = FACETS.map((f) => f.key)): Facet[] {
  return FACETS.filter((f) => keys.includes(f.key)).map(({ key, label }) => {
    const counts = new Map<string, number>();
    for (const b of books) {
      if (!matchesFilters(b, filters, holds, key)) continue;
      for (const v of new Set(facetValues(b, key, holds))) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    for (const v of filters[key] ?? []) if (!counts.has(v)) counts.set(v, 0);
    const order = STATES.map((s) => s.value as string);
    const options = [...counts].map(([value, count]) => ({ value, count, label: valueLabel(key, value) }));
    options.sort((a, b) =>
      key === "status"
        ? order.indexOf(a.value) - order.indexOf(b.value)
        : key === "rating" || key === "year"
          ? b.value.localeCompare(a.value)
          : a.label.localeCompare(b.label),
    );
    return { key, label, options };
  });
}

export function browse(books: ShelfBook[], state: BrowseState, holds: Set<string>) {
  const searched = books.filter((b) => matchesText(b, state.q));
  const shown = sortBooks(searched.filter((b) => matchesFilters(b, state.filters, holds)), state.sort);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const page = Math.min(state.page, pages);
  return {
    total: books.length,
    matched: shown.length,
    pages,
    page,
    books: shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    facets: facets(searched, state.filters, holds),
  };
}

/** One of these, picked at random. random is passed in so it can be tested. */
export function pickRandom<T>(items: T[], random: () => number = Math.random): T | null {
  return items.length ? items[Math.min(items.length - 1, Math.floor(random() * items.length))] : null;
}
