import { describe, expect, it } from "vitest";
import { searchLibrary } from "./search";

const entry = (name: string, designer: string, extra: Partial<Parameters<typeof searchLibrary>[0][number]> = {}) => ({
  name,
  designer,
  patternNumber: null,
  category: null,
  sizeRange: null,
  audience: null,
  ...extra,
});

const entries = [
  entry("Canton Moto Jacket", "Cashmerette", { category: "Outerwear" }),
  entry("M8156", "McCall's", { patternNumber: "M8156" }),
  entry("Hana Swim Shorts", "Greenstyle", { sizeRange: "B–M", category: "Swimwear" }),
];

describe("searchLibrary", () => {
  it("returns everything for an empty query", () => {
    expect(searchLibrary(entries, "  ")).toHaveLength(3);
  });
  it("matches name, designer, number, category and size, every word", () => {
    expect(searchLibrary(entries, "moto").map((e) => e.name)).toEqual(["Canton Moto Jacket"]);
    expect(searchLibrary(entries, "mccall")).toHaveLength(1);
    expect(searchLibrary(entries, "m8156")).toHaveLength(1);
    expect(searchLibrary(entries, "swimwear b–m")).toHaveLength(1);
    expect(searchLibrary(entries, "outerwear greenstyle")).toHaveLength(0);
  });
});
