/**
 * Svix webhook signatures, as Resend sends them: HMAC-SHA256 over
 * "<svix-id>.<svix-timestamp>.<raw body>" with the endpoint's secret, base64-encoded,
 * in "v1,<sig>" entries (space-separated, to allow key rotation). Deliveries more than
 * five minutes from now are rejected, so a captured request can't be replayed later.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const REPLAY_WINDOW_SECONDS = 5 * 60;

export type SvixHeaders = {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
};

export type SvixResult =
  | { ok: true }
  | {
      ok: false;
      reason: "missing_headers" | "bad_secret" | "stale" | "bad_signature";
    };

function secretBytes(secret: string): Buffer | null {
  const raw = secret.trim().replace(/^whsec_/, "");
  if (!raw) return null;
  const bytes = Buffer.from(raw, "base64");
  return bytes.length >= 16 ? bytes : null;
}

export function signSvix(secret: string, id: string, timestamp: string, body: string): string {
  const key = secretBytes(secret);
  if (!key) throw new Error("Bad webhook secret.");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

export function verifySvix(
  headers: SvixHeaders,
  body: string,
  secret: string | undefined,
  nowMs = Date.now(),
): SvixResult {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return { ok: false, reason: "missing_headers" };
  const key = secret ? secretBytes(secret) : null;
  if (!key) return { ok: false, reason: "bad_secret" };
  const ts = Number(timestamp);
  if (!/^\d+$/.test(timestamp) || Math.abs(nowMs / 1000 - ts) > REPLAY_WINDOW_SECONDS)
    return { ok: false, reason: "stale" };

  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  for (const entry of signature.split(" ")) {
    const [version, value] = entry.split(",", 2);
    if (version !== "v1" || !value) continue;
    const given = Buffer.from(value, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return { ok: true };
  }
  return { ok: false, reason: "bad_signature" };
}
