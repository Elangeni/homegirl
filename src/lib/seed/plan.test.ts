import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { parsePatternNumber, parseSizeRange, planSeedImport } from "./plan";

// Synthetic rows in the seed file's shape. Message IDs are made up.
const HEADER = "﻿name,brand,category,date,format,notes,source_email";
const mail = (id: string) => `https://mail.google.com/mail/u/0/#all/${id}`;
const csv = (...rows: string[]) => [HEADER, ...rows].join("\r\n") + "\r\n";

describe("parseCsv", () => {
  it("handles quotes, embedded commas, doubled quotes and blank lines", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n1,\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["1", ""],
    ]);
  });
});

describe("parseSizeRange", () => {
  it.each([
    ["Size 14–32", "14–32"],
    ["Sizes B–M", "B–M"],
    ["Size 0–32, class with pattern", "0–32"],
    ["Cups A–H, bands 28–46", "Cups A–H, bands 28–46"],
    ["12 months–teen 14", "12 months–teen 14"],
    ["Also labeled 10914, size 26–32", "26–32"],
    ["0–20 and 14–32", "0–20 and 14–32"],
    ["US 4–16", "US 4–16"],
    ["Four patterns, XS–4XL", "XS–4XL"],
    ["Full PDF pattern, 0–16", "0–16"],
  ])("%s → %s", (notes, expected) => {
    expect(parseSizeRange(notes)).toBe(expected);
  });

  it.each(["Peter Pan collar", "Add-on", "Resort Collection", "Also purchased in paper in 2023", "Receipt title truncated"])(
    "%s has no size range",
    (notes) => expect(parseSizeRange(notes)).toBeNull(),
  );
});

describe("parsePatternNumber", () => {
  it("reads Big 4 numbers at the start of a name", () => {
    expect(parsePatternNumber("M8156")).toBe("M8156");
    expect(parsePatternNumber("ME2058 – Misses' Coat")).toBe("ME2058");
    expect(parsePatternNumber("Kids' Twirl Dress #108")).toBeNull();
    expect(parsePatternNumber("Canton Moto Jacket")).toBeNull();
  });
});

describe("planSeedImport", () => {
  it("splits format into copies, method and membership", () => {
    const plan = planSeedImport(
      csv(
        `Canton Moto Jacket,Cashmerette,Outerwear,2026-12-04,PDF,,${mail("a1")}`,
        `Savin Coat,Cashmerette,Outerwear,2025-12-11,Club / $0,Repeated $0 confirmations,${mail("a2")} ; ${mail("a3")}`,
        `Sage Skirt,Closet Core Patterns,Skirts,2023-03-18,Crew,,${mail("a4")}`,
        `Core T-Shirt,Closet Core Patterns,Tops,2023-03-15,Free PDF,0–20 and 14–32,${mail("a5")}`,
        `ME2058 – Misses' Coat,Know Me,Outerwear,2023-11-20,PDF / Paper,Also purchased in paper in 2023,${mail("a6")}`,
      ),
      "hash",
    );
    expect(plan.problems).toEqual([]);
    const byTitle = Object.fromEntries(plan.acquisitions.map((a) => [a.titleAsBought, a]));
    expect(byTitle["Canton Moto Jacket"]).toMatchObject({ method: "purchase", releaseType: "single", formats: ["pdf"] });
    expect(byTitle["Savin Coat"]).toMatchObject({
      method: "membership",
      releaseType: "subscription_release",
      collection: "Cashmerette Club",
      price: 0,
      formats: ["pdf"],
    });
    expect(byTitle["Sage Skirt"]).toMatchObject({ method: "membership", collection: "Closet Core Crew" });
    expect(byTitle["Core T-Shirt"]).toMatchObject({ method: "free", price: 0 });
    expect(byTitle["ME2058 – Misses' Coat"].formats).toEqual(["pdf", "paper"]);
    expect(plan.sources[1]).toMatchObject({ externalId: "hash:3", reference: `${mail("a2")} ; ${mail("a3")}` });
  });

  it("moves numbers out of category, Kids into audience, and sizes out of notes", () => {
    const plan = planSeedImport(
      csv(
        `M8156,McCall's,Numbered patterns,2024-10-21,PDF,,${mail("b1")}`,
        `Kids' Woven Peacoat,Ellie and Mac,Kids,2024-11-13,PDF,12 months–teen 14,${mail("b2")}`,
        `Thayer Jacket,Helen's Closet,Outerwear,2026-10-28,PDF,Size 14–32,${mail("b3")}`,
      ),
      "hash",
    );
    const [numbered, kids, thayer] = plan.patterns;
    expect(numbered).toMatchObject({ name: "M8156", patternNumber: "M8156", category: null, key: "mccall s#m8156" });
    expect(kids).toMatchObject({ category: null, audience: "kids", sizeRange: "12 months–teen 14" });
    expect(thayer).toMatchObject({ category: "Outerwear", audience: null, sizeRange: "14–32" });
    expect(thayer.fieldSources).toMatchObject({ name: "hash:4", size_range: "hash:4", craft: "hash:4" });
    expect(thayer.fieldSources.audience).toBeUndefined();
  });

  it("keeps bundles and truncated titles as acquisitions flagged for review", () => {
    const plan = planSeedImport(
      csv(
        `Business Time Bundle,Friday Pattern Company,Bundles,2023-11-30,PDF,Contents not itemized in receipt,${mail("c1")}`,
        `Bikini Bottoms Bundle,Shakti Patterns,Swimwear,2023-06-03,PDF,"Four patterns, XS–4XL",${mail("c2")}`,
        `Soft Cup Bustier Dress (REW…),Daria Patternmaking,Dresses,2025-03-12,PDF,Receipt title truncated,${mail("c3")}`,
      ),
      "hash",
    );
    expect(plan.patterns).toEqual([]);
    expect(plan.acquisitions.map((a) => [a.releaseType, a.contentsStatus, a.patternKey])).toEqual([
      ["bundle", "unidentified", null],
      ["bundle", "unidentified", null],
      ["single", "resolved", null],
    ]);
    expect(plan.reviews.map((r) => r.field)).toEqual(["contents", "contents", "title_as_bought"]);
  });

  it("merges repeat purchases into one pattern and flags disagreements", () => {
    const plan = planSeedImport(
      csv(
        `S9329 – Misses' Dress,Simplicity,Dresses,2023-07-29,Paper,16–24,${mail("d1")}`,
        `S9329,Simplicity,Numbered patterns,2024-01-01,PDF,,${mail("d2")}`,
        `Rika Pants,Closet Core Patterns,Pants & shorts,2024-09-21,PDF,0–20,${mail("d3")}`,
        `rika  pants,closet core patterns,Pants & shorts,2025-01-01,PDF,0–24,${mail("d4")}`,
      ),
      "hash",
    );
    expect(plan.patterns).toHaveLength(2);
    expect(plan.designers.map((d) => d.name)).toEqual(["Simplicity", "Closet Core Patterns"]);
    const [dress, rika] = plan.patterns;
    expect(dress.aliases).toEqual(["S9329 – Misses' Dress", "S9329"]);
    expect(dress.category).toBe("Dresses");
    expect(plan.acquisitions.map((a) => a.patternKey)).toEqual([dress.key, dress.key, rika.key, rika.key]);
    expect(plan.reviews).toEqual([
      expect.objectContaining({ target: { kind: "pattern", patternKey: rika.key }, field: "size_range", proposedValue: "0–24" }),
    ]);
  });

  it("refuses files it can't read safely", () => {
    expect(planSeedImport("name,brand\nA,B\n", "hash").problems[0]).toMatch(/missing these columns/);
    const plan = planSeedImport(csv(`A,B,Tops,2024-01-01,Hologram,,${mail("e1")}`, `C,D,Tops,01/02/2024,PDF,,`), "hash");
    expect(plan.problems).toEqual([
      'Row 2 has a format I don\'t recognize: "Hologram".',
      'Row 3 has a date that isn\'t YYYY-MM-DD: "01/02/2024".',
    ]);
  });

  it("is deterministic", () => {
    const text = csv(`M8156,McCall's,Numbered patterns,2024-10-21,PDF,,${mail("f1")}`);
    expect(planSeedImport(text, "h")).toEqual(planSeedImport(text, "h"));
  });
});
