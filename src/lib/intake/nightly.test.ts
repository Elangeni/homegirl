import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { runNightly, shouldAlert } from "./nightly";

vi.mock("../enrich/run", () => ({ recordedBatch: async () => ({ processed: 0, covers: 0, remaining: 0, blocked: {} }) }));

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

describe("runNightly", () => {
  it("only looks up covers and details: no emails read, no patterns imported", async () => {
    // Everything the old imports needed is present, so only the code keeps them off.
    vi.stubEnv("RAVELRY_API_USERNAME", "u");
    vi.stubEnv("RAVELRY_API_PASSWORD", "p");
    vi.stubEnv("RAVELRY_USERNAME", "me");
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network expected"));
    const tables = new Set<string>();
    const answer = { data: { id: "run" }, error: null };
    const query: Record<string, unknown> = { then: (done: (v: typeof answer) => void) => done(answer) };
    for (const m of ["insert", "update", "select", "single", "eq"]) query[m] = () => query;
    const supabase = { from: (t: string) => (tables.add(t), query) } as unknown as SupabaseClient;

    const result = await runNightly(supabase, "owner", { budgetMs: 1000, resendKey: "r" });

    expect(result).toMatchObject({ status: "done", summary: { enrichment: { batches: 1 } } });
    expect(result.summary).not.toHaveProperty("intake");
    expect(result.summary).not.toHaveProperty("ravelry");
    expect([...tables]).toEqual(["nightly_runs"]);
    expect(network).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
});
