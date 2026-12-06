import { describe, expect, it } from "vitest";
import { coverPhotoUrl, craftOf, ravelryDate, ravelryPlan, toolSizes } from "./plan";
import type { RavelryPattern } from "./types";

const cardigan: RavelryPattern = {
  id: 101,
  name: "Example Cardigan",
  permalink: "example-cardigan",
  free: false,
  craft: { name: "Knitting", permalink: "knitting" },
  pattern_author: { name: "Example Knits", users: [{ id: 7 }] },
  pattern_categories: [{ name: "Cardigan" }],
  notes: "A cozy cardigan.\r\n",
  sizes_available: "XS–3XL",
  yarn_weight: { name: "DK" },
  yardage: 900,
  yardage_max: 1600,
  gauge_description: "22 stitches = 4 inches",
  pattern_needle_sizes: [
    { name: "US 6 - 4.0 mm", knitting: true },
    { name: "US 4 - 3.5 mm", knitting: true },
  ],
  photos: [
    { sort_order: 2, user_id: 7, medium2_url: "https://images.example.com/second.jpg" },
    { sort_order: 1, user_id: 99, medium2_url: "https://images.example.com/project.jpg" },
  ],
};

const amigurumi: RavelryPattern = {
  id: 202,
  name: "Example Bunny",
  permalink: "example-bunny",
  free: true,
  craft: { name: "Crochet" },
  pattern_author: { name: "Example Hooks" },
  pattern_needle_sizes: [{ name: "4.0 mm", crochet: true, hook: "G" }],
};

describe("helpers", () => {
  it("maps crafts, leaving out crafts the library doesn't cover", () => {
    expect(craftOf(cardigan)).toBe("knitting");
    expect(craftOf({ id: 1, craft: { name: "Machine Knitting" } })).toBe("knitting");
    expect(craftOf(amigurumi)).toBe("crochet");
    expect(craftOf({ id: 1, craft: { name: "Weaving" } })).toBeNull();
    expect(craftOf({ id: 1 })).toBeNull();
  });

  it("reads Ravelry's dates", () => {
    expect(ravelryDate("2024/01/05 12:00:00 -0500")).toBe("2024-01-05");
    expect(ravelryDate("2024-01-05T12:00:00Z")).toBe("2024-01-05");
    expect(ravelryDate(null)).toBeNull();
  });

  it("splits needles from hooks", () => {
    expect(toolSizes(cardigan, "knitting")).toEqual({ needles: "US 6 - 4.0 mm, US 4 - 3.5 mm", hooks: null });
    expect(toolSizes(amigurumi, "crochet")).toEqual({ needles: null, hooks: "4.0 mm" });
    expect(toolSizes({ id: 1, pattern_needle_sizes: "5 mm" }, "crochet")).toEqual({ needles: null, hooks: "5 mm" });
  });

  it("prefers the designer's own photo for the cover", () => {
    expect(coverPhotoUrl(cardigan)).toBe("https://images.example.com/second.jpg");
    expect(coverPhotoUrl({ ...cardigan, pattern_author: { name: "Example Knits" } })).toBe("https://images.example.com/project.jpg");
    expect(coverPhotoUrl(amigurumi)).toBeNull();
  });
});

describe("ravelryPlan", () => {
  it("files a PDF purchase with only what Ravelry states", () => {
    const plan = ravelryPlan([
      { volume: { id: 1, title: "Example Cardigan", pattern_id: 101, created_at: "2026/12/01 09:00:00 -0800" }, type: "pdf", patterns: [cardigan] },
    ]);
    expect(plan.problems).toEqual([]);
    expect(plan.sources.map((s) => s.externalId)).toEqual(["volume:1"]);
    expect(plan.designers).toEqual([{ key: "example knits", name: "Example Knits" }]);
    const [p] = plan.patterns;
    expect(p).toMatchObject({
      key: "ravelry:101",
      name: "Example Cardigan",
      craft: "knitting",
      ravelryPatternId: 101,
      category: "Cardigan",
      sizeRange: "XS–3XL",
      audience: null,
      details: {
        description: "A cozy cardigan.",
        product_url: "https://www.ravelry.com/patterns/library/example-cardigan",
        yarn_weight: "DK",
        yardage: "900–1600 yards",
        gauge: "22 stitches = 4 inches",
        needle_sizes: "US 6 - 4.0 mm, US 4 - 3.5 mm",
      },
    });
    expect(p.details?.hook_sizes).toBeUndefined();
    expect(p.fieldSources.description).toBe("volume:1");
    expect(plan.acquisitions).toEqual([
      expect.objectContaining({
        lineItemKey: "pattern:101",
        method: "purchase",
        price: null,
        acquiredOn: "2026-12-01",
        formats: ["pdf"],
        releaseType: "single",
        collection: null,
      }),
    ]);
    expect(plan.reviews).toEqual([]);
  });

  it("gives each pattern in a book its own entry, with the book as the collection", () => {
    const plan = ravelryPlan([
      { volume: { id: 2, title: "Example Book", pattern_source_id: 55 }, type: "book", patterns: [cardigan, amigurumi] },
    ]);
    expect(plan.patterns.map((p) => p.key)).toEqual(["ravelry:101", "ravelry:202"]);
    expect(plan.acquisitions.map((a) => [a.lineItemKey, a.collection, a.releaseType, a.formats])).toEqual([
      ["pattern:101", "Example Book", "bundle", []],
      ["pattern:202", "Example Book", "bundle", []],
    ]);
    expect(plan.acquisitions[1]).toMatchObject({ method: "free", price: 0 });
  });

  it("flags a book whose patterns Ravelry doesn't list, and skips crafts outside the library", () => {
    const plan = ravelryPlan([
      { volume: { id: 3, title: "Mystery Magazine", pattern_source_id: 66 }, type: "magazine", patterns: [] },
      { volume: { id: 4, title: "Example Weave", pattern_id: 303 }, type: "pdf", patterns: [{ id: 303, name: "Example Weave", craft: { name: "Weaving" }, pattern_author: { name: "X" } }] },
    ]);
    expect(plan.reviews).toEqual([expect.objectContaining({ field: "contents", target: { kind: "acquisition", sourceExternalId: "volume:3", lineItemKey: "contents" } })]);
    expect(plan.acquisitions).toEqual([expect.objectContaining({ contentsStatus: "unidentified", patternKey: null })]);
    expect(plan.patterns).toEqual([]);
    expect(plan.skipped).toBe(1);
    expect(plan.sources).toHaveLength(2);
  });

  it("is deterministic", () => {
    const items = [{ volume: { id: 1, pattern_id: 101 }, type: "pdf" as const, patterns: [cardigan] }];
    expect(ravelryPlan(items)).toEqual(ravelryPlan(items));
  });
});
