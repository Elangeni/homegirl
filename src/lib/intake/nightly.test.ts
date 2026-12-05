import { describe, expect, it } from "vitest";
import { shouldAlert } from "./nightly";

const run = (status: "done" | "failed" | "running", alerted_at: string | null = null) => ({ status, alerted_at });

describe("shouldAlert", () => {
  it("stays quiet after one failure", () => {
    expect(shouldAlert([run("failed"), run("done")])).toBe(false);
  });

  it("alerts on the second failure in a row", () => {
    expect(shouldAlert([run("failed"), run("failed"), run("done")])).toBe(true);
  });

  it("alerts once per streak", () => {
    expect(shouldAlert([run("failed"), run("failed", "2026-12-05"), run("failed")])).toBe(false);
  });

  it("starts over after a good night", () => {
    expect(shouldAlert([run("failed"), run("done"), run("failed", "2026-12-01"), run("failed")])).toBe(false);
    expect(shouldAlert([run("failed"), run("failed"), run("done"), run("failed", "2026-12-01")])).toBe(true);
  });
});
