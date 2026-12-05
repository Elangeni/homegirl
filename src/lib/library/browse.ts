/**
 * Library browsing: filters, search, sort and view, as pure functions over the
 * library entries. Filters live in the URL (so a view can be bookmarked and the back
 * button works); view, image mode and sort are also saved as preferences.
 */
import { normalizeKey } from "../keys";

export type Craft = "sewing" | "knitting" | "crochet";
export type SortKey = "name" | "designer" | "acquired" | "added";
export type ViewKey = "grid" | "list";
export type ImageMode = "cover" | "drawing";
export type Missing = "image" | "details";

export type BrowseEntry = {
  id: string;
  name: string;
  craft: Craft;
  designer: string;
  patternNumber: string | null;
  category: string | null;
  audience: string | null;
  sizeRange: string | null;
  formats: string[];
  memberships: string[];
  firstAcquired: string | null;
  createdAt: string;
  favorite: boolean;
  coverId: string | null;
  lineDrawingId: string | null;
};

export type BrowseState = {
  q: string;
  craft: Craft | null;
  category: string | null;
  designer: string | null;
  format: string | null;
  audience: string | null;
  favorites: boolean;
  missing: Missing | null;
  sort: SortKey;
  view: ViewKey;
  image: ImageMode;
};

export const LIBRARY_PREFS_KEY = "library.browse";

export type BrowsePrefs = Partial<Pick<BrowseState, "sort" | "view" | "image">>;

export const DEFAULT_STATE: BrowseState = {
  q: "",
  craft: null,
  category: null,
  designer: null,
  format: null,
  audience: null,
  favorites: false,
  missing: null,
  sort: "name",
  view: "grid",
  image: "cover",
};

const CRAFTS = new Set(["sewing", "knitting", "crochet"]);
const SORTS = new Set(["name", "designer", "acquired", "added"]);
const VIEWS = new Set(["grid", "list"]);
const IMAGES = new Set(["cover", "drawing"]);
const MISSING = new Set(["image", "details"]);

function one(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t.slice(0, 200) : null;
}

/** Reads the URL, falling back to saved preferences and then the defaults. Unknown values are ignored. */
export function parseBrowse(params: Record<string, string | string[] | undefined>, prefs: BrowsePrefs = {}): BrowseState {
  const pick = <T extends string>(key: string, allowed: Set<string>, fallback: T): T => {
    const v = one(params[key]);
    return v && allowed.has(v) ? (v as T) : fallback;
  };
  const savedSort = prefs.sort && SORTS.has(prefs.sort) ? prefs.sort : DEFAULT_STATE.sort;
  const savedView = prefs.view && VIEWS.has(prefs.view) ? prefs.view : DEFAULT_STATE.view;
  const savedImage = prefs.image && IMAGES.has(prefs.image) ? prefs.image : DEFAULT_STATE.image;
  return {
    q: one(params.q) ?? "",
    craft: pick<Craft | "">("craft", CRAFTS, "") || null,
    category: one(params.category),
    designer: one(params.designer),
    format: one(params.format),
    audience: one(params.audience),
    favorites: one(params.favorites) === "1",
    missing: pick<Missing | "">("missing", MISSING, "") || null,
    sort: pick("sort", SORTS, savedSort),
    view: pick("view", VIEWS, savedView),
    image: pick("image", IMAGES, savedImage),
  };
}

/** The URL for a state, leaving out anything at its default so links stay short. */
export function browseHref(state: BrowseState, change: Partial<BrowseState> = {}): string {
  const next = { ...state, ...change };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  for (const key of ["craft", "category", "designer", "format", "audience", "missing"] as const) {
    if (next[key]) params.set(key, next[key]!);
  }
  if (next.favorites) params.set("favorites", "1");
  // Defaults are left out, except when this link is choosing them: a saved preference
  // would otherwise win over the explicit choice.
  for (const key of ["sort", "view", "image"] as const) {
    if (next[key] !== DEFAULT_STATE[key] || key in change) params.set(key, next[key]);
  }
  const query = params.toString();
  return query ? `/patterns?${query}` : "/patterns";
}

/** Metadata the owner would expect for this craft; missing any counts as incomplete. */
export function isIncomplete(e: BrowseEntry): boolean {
  return !e.category || !e.sizeRange;
}

export function hasVerifiedImage(e: BrowseEntry): boolean {
  return Boolean(e.coverId || e.lineDrawingId);
}

function matchesSearch(e: BrowseEntry, terms: string[]): boolean {
  if (!terms.length) return true;
  const words = normalizeKey([e.name, e.designer, e.patternNumber, e.category, e.sizeRange, ...e.memberships].join(" ")) ?? "";
  // Also match with spaces removed, so "mccalls" finds "McCall's" and "tshirt" finds "T-Shirt".
  const haystack = `${words} ${words.replace(/ /g, "")}`;
  return terms.every((t) => haystack.includes(t));
}

function matches(e: BrowseEntry, s: BrowseState, terms: string[], except?: keyof BrowseState): boolean {
  return (
    (except === "craft" || !s.craft || e.craft === s.craft) &&
    (except === "category" || !s.category || (s.category === "none" ? !e.category : e.category === s.category)) &&
    (except === "designer" || !s.designer || e.designer === s.designer) &&
    (except === "format" || !s.format || e.formats.includes(s.format)) &&
    (except === "audience" || !s.audience || (e.audience ?? "unknown") === s.audience) &&
    (!s.favorites || e.favorite) &&
    (!s.missing || (s.missing === "image" ? !hasVerifiedImage(e) : isIncomplete(e))) &&
    matchesSearch(e, terms)
  );
}

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

export function sortEntries(entries: BrowseEntry[], sort: SortKey): BrowseEntry[] {
  const list = [...entries];
  if (sort === "name") return list.sort((a, b) => byText(a.name, b.name));
  if (sort === "designer") return list.sort((a, b) => byText(a.designer, b.designer) || byText(a.name, b.name));
  if (sort === "added") return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || byText(a.name, b.name));
  // Newest purchase first; patterns with no date go last.
  return list.sort(
    (a, b) =>
      (b.firstAcquired ?? "").localeCompare(a.firstAcquired ?? "") || byText(a.name, b.name),
  );
}

export type Facet = { value: string; label: string; count: number };

/** Options for one filter, counted against every other active filter, so choices never lead to nothing. */
function facet(entries: BrowseEntry[], s: BrowseState, terms: string[], key: "craft" | "category" | "designer" | "format" | "audience") {
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (!matches(e, s, terms, key)) continue;
    const values =
      key === "format" ? e.formats : key === "category" ? [e.category ?? "none"] : key === "audience" ? [e.audience ?? "unknown"] : [e[key]];
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return counts;
}

const FORMAT_LABEL: Record<string, string> = { pdf: "PDF", paper: "Paper" };
const AUDIENCE_LABEL: Record<string, string> = { adult: "Adult", kids: "Kids", unknown: "Not stated" };
const CRAFT_LABEL: Record<string, string> = { sewing: "Sewing", knitting: "Knitting", crochet: "Crochet" };

export function labelFor(key: "craft" | "category" | "format" | "audience" | "designer", value: string): string {
  if (key === "format") return FORMAT_LABEL[value] ?? value;
  if (key === "audience") return AUDIENCE_LABEL[value] ?? value;
  if (key === "craft") return CRAFT_LABEL[value] ?? value;
  if (key === "category" && value === "none") return "No category";
  return value;
}

export type BrowseResult = {
  shown: BrowseEntry[];
  total: number;
  facets: Record<"craft" | "category" | "designer" | "format" | "audience", Facet[]>;
  missingImage: number;
  incomplete: number;
  favorites: number;
};

export function browse(entries: BrowseEntry[], s: BrowseState): BrowseResult {
  const terms = (normalizeKey(s.q) ?? "").split(" ").filter(Boolean);
  const shown = sortEntries(
    entries.filter((e) => matches(e, s, terms)),
    s.sort,
  );
  const toFacets = (key: "craft" | "category" | "designer" | "format" | "audience") =>
    [...facet(entries, s, terms, key)]
      .map(([value, count]) => ({ value, label: labelFor(key, value), count }))
      .sort((a, b) => (a.value === "none" || a.value === "unknown" ? 1 : b.value === "none" || b.value === "unknown" ? -1 : byText(a.label, b.label)));
  return {
    shown,
    total: entries.length,
    facets: {
      craft: toFacets("craft"),
      category: toFacets("category"),
      designer: toFacets("designer"),
      format: toFacets("format"),
      audience: toFacets("audience"),
    },
    missingImage: entries.filter((e) => !hasVerifiedImage(e)).length,
    incomplete: entries.filter(isIncomplete).length,
    favorites: entries.filter((e) => e.favorite).length,
  };
}

/** Active filters, each with the link that removes it. */
export function activeFilters(s: BrowseState): { key: string; label: string; href: string }[] {
  const out: { key: string; label: string; href: string }[] = [];
  if (s.q) out.push({ key: "q", label: `“${s.q}”`, href: browseHref(s, { q: "" }) });
  for (const key of ["craft", "category", "designer", "format", "audience"] as const) {
    const v = s[key];
    if (v) out.push({ key, label: labelFor(key, v), href: browseHref(s, { [key]: null }) });
  }
  if (s.favorites) out.push({ key: "favorites", label: "Favorites", href: browseHref(s, { favorites: false }) });
  if (s.missing) {
    out.push({
      key: "missing",
      label: s.missing === "image" ? "No image" : "Missing details",
      href: browseHref(s, { missing: null }),
    });
  }
  return out;
}

export function clearFiltersHref(s: BrowseState): string {
  return browseHref({ ...DEFAULT_STATE, sort: s.sort, view: s.view, image: s.image });
}
