import { describe, expect, it } from "vitest";
import { clockText, msToNextMinute } from "./clock";

describe("launcher clock", () => {
  it("uses a 12-hour clock with AM/PM and no seconds", () => {
    const c = clockText(new Date("2026-12-04T21:05:42Z"), "en-US", "UTC");
    expect(c).toMatchObject({ time: "9:05", period: "PM", date: "Friday, December 4, 2026" });
  });
  it("rolls over at midnight to the next day", () => {
    expect(clockText(new Date("2026-12-04T23:59:59Z"), "en-US", "UTC")).toMatchObject({ time: "11:59", period: "PM", date: "Friday, December 4, 2026" });
    expect(clockText(new Date("2026-12-05T00:00:00Z"), "en-US", "UTC")).toMatchObject({ time: "12:00", period: "AM", date: "Saturday, December 5, 2026" });
  });
  it("follows the device's time zone", () => {
    const instant = new Date("2026-12-05T03:30:00Z");
    expect(clockText(instant, "en-US", "America/Los_Angeles")).toMatchObject({ time: "7:30", period: "PM", date: "Friday, December 4, 2026" });
    expect(clockText(instant, "en-US", "Asia/Tokyo")).toMatchObject({ time: "12:30", period: "PM", date: "Saturday, December 5, 2026" });
  });
  it("waits until the next minute", () => {
    expect(msToNextMinute(new Date("2026-12-04T10:00:59.500Z"))).toBe(500);
    expect(msToNextMinute(new Date("2026-12-04T10:00:00.000Z"))).toBe(60_000);
  });
});
