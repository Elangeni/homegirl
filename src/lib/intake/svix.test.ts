import { describe, expect, it } from "vitest";
import { signSvix, verifySvix } from "./svix";

// A made-up test secret, not a real one.
const SECRET = `whsec_${Buffer.from("homegirl-test-secret-0123456789").toString("base64")}`;
const BODY = '{"type":"email.received","data":{"email_id":"e1"}}';
const NOW = 1_800_000_000_000;
const TS = String(NOW / 1000);

describe("verifySvix", () => {
  it("accepts a correctly signed, fresh delivery", () => {
    const signature = signSvix(SECRET, "msg_1", TS, BODY);
    expect(verifySvix({ id: "msg_1", timestamp: TS, signature }, BODY, SECRET, NOW)).toEqual({ ok: true });
  });

  it("accepts any matching signature among several (key rotation)", () => {
    const signature = `v1,AAAA ${signSvix(SECRET, "msg_1", TS, BODY)}`;
    expect(verifySvix({ id: "msg_1", timestamp: TS, signature }, BODY, SECRET, NOW).ok).toBe(true);
  });

  it("rejects a changed body, id or secret", () => {
    const signature = signSvix(SECRET, "msg_1", TS, BODY);
    expect(verifySvix({ id: "msg_1", timestamp: TS, signature }, BODY + " ", SECRET, NOW)).toEqual({
      ok: false,
      reason: "bad_signature",
    });
    expect(verifySvix({ id: "msg_2", timestamp: TS, signature }, BODY, SECRET, NOW).ok).toBe(false);
    const other = `whsec_${Buffer.from("another-test-secret-9876543210").toString("base64")}`;
    expect(verifySvix({ id: "msg_1", timestamp: TS, signature }, BODY, other, NOW).ok).toBe(false);
  });

  it("rejects deliveries outside the five-minute window", () => {
    const old = String(NOW / 1000 - 301);
    const signature = signSvix(SECRET, "msg_1", old, BODY);
    expect(verifySvix({ id: "msg_1", timestamp: old, signature }, BODY, SECRET, NOW)).toEqual({
      ok: false,
      reason: "stale",
    });
  });

  it("fails closed without headers or a secret", () => {
    expect(verifySvix({ id: null, timestamp: TS, signature: "v1,x" }, BODY, SECRET, NOW)).toEqual({
      ok: false,
      reason: "missing_headers",
    });
    expect(verifySvix({ id: "m", timestamp: TS, signature: "v1,x" }, BODY, undefined, NOW)).toEqual({
      ok: false,
      reason: "bad_secret",
    });
    expect(verifySvix({ id: "m", timestamp: TS, signature: "v1,x" }, BODY, "whsec_", NOW)).toEqual({
      ok: false,
      reason: "bad_secret",
    });
  });
});
