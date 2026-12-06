/**
 * Book Counter rules, pure so they can be tested. The year is always the device's own
 * local year; the server only checks it's plausible (within a day of UTC's).
 */
export const MIN_DIGITS = 2;

/** The local calendar year on this device right now. */
export function localYear(now: Date = new Date()): number {
  return now.getFullYear();
}

/** Years a device anywhere on Earth could be in right now. */
export function plausibleYears(now: Date = new Date()): number[] {
  const y = now.getUTCFullYear();
  return [y - 1, y, y + 1];
}

export function isPlausibleYear(year: number, now: Date = new Date()): boolean {
  const earliest = new Date(now.getTime() - 26 * 3600_000).getUTCFullYear();
  const latest = new Date(now.getTime() + 26 * 3600_000).getUTCFullYear();
  return Number.isInteger(year) && year >= earliest && year <= latest;
}

/** The count as split-flap digits: at least two, more as it grows. */
export function flapDigits(count: number, minDigits = MIN_DIGITS): string[] {
  return String(Math.max(0, Math.floor(count))).padStart(minDigits, "0").split("");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isTallyId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);
