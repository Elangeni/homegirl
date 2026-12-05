import { describe, expect, it } from "vitest";
import { activeFilters, browse, browseHref, clearFiltersHref, DEFAULT_STATE, parseBrowse, type BrowseEntry } from "./browse";

const entry = (over: Partial<BrowseEntry>): BrowseEntry => ({
  id: over.name ?? "x",
  name: "X",
  craft: "sewing",
  designer: "Closet Core Patterns",
  patternNumber: null,
  category: "Dresses",
  audience: null,
  sizeRange: "0–20",
  formats: ["pdf"],
  memberships: [],
  firstAcquired: null,
  createdAt: "2026-12-01T00:00:00Z",
  favorite: false,
  coverId: null,
  lineDrawingId: null,
  ...over,
});

const library = [
  entry({ name: "Fiona Sundress", coverId: "c1", firstAcquired: "2024-05-01", favorite: true }),
  entry({ name: "Ginger Jeans", category: "Pants & shorts", formats: ["pdf", "paper"], firstAcquired: "2023-01-01" }),
  entry({ name: "M8156", designer: "McCall's", patternNumber: "M8156", category: null, sizeRange: null, formats: ["paper"] }),
  entry({ name: "East Burra Cardigan", craft: "knitting", designer: "Kate Davies", category: "Tops", sizeRange: null, lineDrawingId: "d1" }),
  entry({ name: "Kids Romper", designer: "Made for Mermaids", category: "Jumpsuits & sets", audience: "kids", firstAcquired: "2025-02-02" }),
];

describe("library browsing", () => {
  it("searches name, designer, number and category, all terms together", () => {
    const s = (q: string) => browse(library, { ...DEFAULT_STATE, q }).shown.map((e) => e.name);
    expect(s("m8156")).toEqual(["M8156"]);
    expect(s("mccalls")).toEqual(["M8156"]);
    expect(s("McCall's")).toEqual(["M8156"]);
    expect(s("closet pants")).toEqual(["Ginger Jeans"]);
    expect(s("kate")).toEqual(["East Burra Cardigan"]);
    expect(s("nothing like this")).toEqual([]);
  });

  it("combines filters, and counts each filter's options against the others", () => {
    const state = { ...DEFAULT_STATE, craft: "sewing" as const, format: "paper" };
    const r = browse(library, state);
    expect(r.shown.map((e) => e.name)).toEqual(["Ginger Jeans", "M8156"]);
    expect(r.facets.designer).toEqual([
      { value: "Closet Core Patterns", label: "Closet Core Patterns", count: 1 },
      { value: "McCall's", label: "McCall's", count: 1 },
    ]);
    // Craft options ignore the craft filter itself, so switching craft is always possible.
    expect(r.facets.craft.map((f) => f.value).sort()).toEqual(["sewing"]);
    expect(browse(library, { ...DEFAULT_STATE, format: "pdf" }).facets.craft.map((f) => f.value).sort()).toEqual(["knitting", "sewing"]);
  });

  it("finds patterns with no category, no image or missing details", () => {
    expect(browse(library, { ...DEFAULT_STATE, category: "none" }).shown.map((e) => e.name)).toEqual(["M8156"]);
    const r = browse(library, { ...DEFAULT_STATE, missing: "image" });
    expect(r.shown.map((e) => e.name)).toEqual(["Ginger Jeans", "Kids Romper", "M8156"]);
    expect(r.missingImage).toBe(3);
    expect(browse(library, { ...DEFAULT_STATE, missing: "details" }).shown.map((e) => e.name)).toEqual(["East Burra Cardigan", "M8156"]);
  });

  it("sorts by name, designer and newest purchase", () => {
    expect(browse(library, { ...DEFAULT_STATE, sort: "acquired" }).shown.map((e) => e.name).slice(0, 3)).toEqual([
      "Kids Romper",
      "Fiona Sundress",
      "Ginger Jeans",
    ]);
    expect(browse(library, { ...DEFAULT_STATE, sort: "designer" }).shown[0].designer).toBe("Closet Core Patterns");
  });

  it("shows favorites only when asked", () => {
    expect(browse(library, { ...DEFAULT_STATE, favorites: true }).shown.map((e) => e.name)).toEqual(["Fiona Sundress"]);
  });

  it("reads the URL over saved preferences, and ignores unknown values", () => {
    expect(parseBrowse({}, { view: "list", sort: "designer" })).toMatchObject({ view: "list", sort: "designer", image: "cover" });
    expect(parseBrowse({ view: "grid", sort: "bogus", craft: "weaving" }, { view: "list" })).toMatchObject({ view: "grid", sort: "name", craft: null });
  });

  it("builds short links, and an explicit choice beats a saved preference", () => {
    const s = parseBrowse({ q: "jeans", craft: "sewing" }, { sort: "designer" });
    expect(browseHref(s)).toBe("/patterns?q=jeans&craft=sewing&sort=designer");
    expect(browseHref(s, { sort: "name" })).toBe("/patterns?q=jeans&craft=sewing&sort=name");
    expect(activeFilters(s).map((f) => [f.label, f.href])).toEqual([
      ["“jeans”", "/patterns?craft=sewing&sort=designer"],
      ["Sewing", "/patterns?q=jeans&sort=designer"],
    ]);
    expect(clearFiltersHref(s)).toBe("/patterns?sort=designer");
  });
});
