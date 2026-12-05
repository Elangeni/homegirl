import { expect, it } from "vitest";
import { hasCronSecret } from "./cron";

it("accepts only the exact cron secret", () => {
  const secret = "a-long-enough-test-secret";
  expect(hasCronSecret(`Bearer ${secret}`, secret)).toBe(true);
  expect(hasCronSecret(`Bearer ${secret}x`, secret)).toBe(false);
  expect(hasCronSecret(null, secret)).toBe(false);
  expect(hasCronSecret("Bearer ", "")).toBe(false); // unset secret never matches
  expect(hasCronSecret("Bearer short", "short")).toBe(false); // too short to trust
});
