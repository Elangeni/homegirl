import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { garmentArtFor, GENERIC_ART } from "./garment-art";

describe("garmentArtFor", () => {
  it.each([
    ["Tops", "tops"],
    ["Dresses", "dresses"],
    ["Skirts", "skirts"],
    ["Pants & shorts", "pants"],
    ["Jumpsuits & sets", "jumpsuits"],
    ["Outerwear", "coats"],
    ["Activewear", "activewear"],
    ["Swimwear", "swimwear"],
    ["Sports bra", "activewear"],
    ["Shirtdress", "dresses"],
    ["Cardigan", "tops"],
  ])("maps %s to %s", (category, key) => {
    expect(garmentArtFor(category).key).toBe(key);
  });

  it.each([null, undefined, "", "Quilts", "Bags & accessories", "Intimates & sleepwear", "Something new"])(
    "falls back to generic for %s",
    (category) => {
      expect(garmentArtFor(category)).toEqual(GENERIC_ART);
    },
  );

  it("points at art files that exist", () => {
    for (const c of ["Tops", "Pants", "Skirts", "Dresses", "Jumpsuits", "Coats", "Activewear", "Swimwear", null]) {
      const { src } = garmentArtFor(c);
      expect(existsSync(join(process.cwd(), "public", src))).toBe(true);
    }
  });
});
