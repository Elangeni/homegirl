import { describe, expect, it } from "vitest";
import { flapDigits, isPlausibleYear, isTallyId, plausibleYears } from "./model";

describe("Book Counter rules", () => {
  it("shows at least two flap digits", () => {
    expect(flapDigits(0)).toEqual(["0", "0"]);
    expect(flapDigits(7)).toEqual(["0", "7"]);
    expect(flapDigits(42)).toEqual(["4", "2"]);
    expect(flapDigits(108)).toEqual(["1", "0", "8"]);
  });

  it("accepts the local year anywhere on Earth around New Year, and nothing else", () => {
    const newYearUtc = new Date("2027-01-01T00:30:00Z"); // still Dec 31 in Los Angeles
    expect(isPlausibleYear(2026, newYearUtc)).toBe(true);
    expect(isPlausibleYear(2027, newYearUtc)).toBe(true);
    expect(isPlausibleYear(2025, newYearUtc)).toBe(false);
    const midYear = new Date("2026-06-15T12:00:00Z");
    expect(isPlausibleYear(2026, midYear)).toBe(true);
    expect(isPlausibleYear(2027, midYear)).toBe(false);
    expect(isPlausibleYear(2026.5, midYear)).toBe(false);
    expect(plausibleYears(midYear)).toEqual([2025, 2026, 2027]);
  });

  it("only takes press ids that are UUIDs", () => {
    expect(isTallyId("8f14e45f-ceea-467f-a0e6-4b1f8f1f5f21")).toBe(true);
    expect(isTallyId("1; drop table")).toBe(false);
    expect(isTallyId(5)).toBe(false);
  });
});
