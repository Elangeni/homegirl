import { timingSafeEqual } from "node:crypto";

/** True when the request carries the configured cron secret (Vercel sends it as a bearer token). */
export function hasCronSecret(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(authorization);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
