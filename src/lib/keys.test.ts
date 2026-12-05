import { describe, expect, it } from "vitest";
import { normalizeKey } from "./keys";

describe("normalizeKey", () => {
  it("treats styling and punctuation differences as the same key", () => {
    expect(normalizeKey("Closet Core Patterns")).toBe("closet core patterns");
    expect(normalizeKey("  closet-core  PATTERNS! ")).toBe("closet core patterns");
    expect(normalizeKey("Upton Dress & Skirt")).toBe("upton dress skirt");
  });

  it("keeps Big 4 pattern numbers intact", () => {
    expect(normalizeKey("M8156")).toBe("m8156");
  });

  it("returns null for empty input", () => {
    expect(normalizeKey("")).toBeNull();
    expect(normalizeKey(" -- ")).toBeNull();
    expect(normalizeKey(null)).toBeNull();
  });
});
