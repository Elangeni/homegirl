/**
 * Clock text for the launcher, in the device's own time zone and locale.
 * Pure so midnight and time zone changes can be tested.
 */
export type ClockText = { time: string; period: string; date: string; iso: string };

export function clockText(now: Date, locale?: string, timeZone?: string): ClockText {
  const parts = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hour12: true, timeZone }).formatToParts(now);
  const time = parts
    .filter((p) => p.type !== "dayPeriod")
    .map((p) => p.value)
    .join("")
    .trim();
  const period = parts.find((p) => p.type === "dayPeriod")?.value.toUpperCase() ?? "";
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone }).format(now);
  return { time, period, date, iso: now.toISOString() };
}

/** Milliseconds until the next minute starts, so the clock ticks on the minute. */
export function msToNextMinute(now: Date): number {
  return 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds());
}
