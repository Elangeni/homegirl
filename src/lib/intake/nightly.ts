/**
 * The nightly run: looks up covers and details for patterns already in the library.
 * It never adds a pattern. Patterns are added by hand; reading receipt emails and the
 * nightly Ravelry sync were turned off in December 2026 (Ravelry can still be synced
 * from Sources). Each run is logged in nightly_runs.
 * If it fails two nights in a row, the owner gets one email, and no more until a
 * night succeeds again.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { recordedBatch } from "../enrich/run";

export type RunRecord = {
  status: "running" | "done" | "failed";
  alerted_at: string | null;
};

/** Alert when the latest runs end in a failure streak of 2+ that hasn't been alerted yet. */
export function shouldAlert(latestFirst: RunRecord[]): boolean {
  const streak: RunRecord[] = [];
  for (const run of latestFirst) {
    if (run.status !== "failed") break;
    streak.push(run);
  }
  return streak.length >= 2 && streak.every((r) => !r.alerted_at);
}

export type NightlySummary = {
  enrichment: {
    batches: number;
    processed: number;
    covers: number;
    remaining: number | null;
    blocked: string[];
  };
};

type Env = { resendKey?: string; alertFrom?: string; budgetMs: number };

export async function runNightly(
  supabase: SupabaseClient,
  ownerId: string,
  env: Env,
): Promise<{
  status: "done" | "failed";
  summary: NightlySummary;
  error: string | null;
}> {
  const started = Date.now();
  const { data: run } = await supabase.from("nightly_runs").insert({ owner_id: ownerId }).select("id").single();
  const summary: NightlySummary = {
    enrichment: {
      batches: 0,
      processed: 0,
      covers: 0,
      remaining: null,
      blocked: [],
    },
  };
  const problems: string[] = [];

  try {
    const e = summary.enrichment;
    while (Date.now() - started < env.budgetMs) {
      const s = await recordedBatch(supabase, ownerId, "scheduled", {
        budgetMs: 40_000,
        maxPatterns: 15,
      });
      e.batches += 1;
      e.processed += s.processed;
      e.covers += s.covers;
      e.remaining = s.remaining;
      e.blocked = [...new Set([...e.blocked, ...Object.keys(s.blocked)])];
      if (s.remaining === 0 || s.processed === 0) break;
    }
  } catch (error) {
    problems.push(`Enrichment: ${error instanceof Error ? error.message : "failed"}`);
  }

  const status = problems.length ? "failed" : "done";
  const error = problems.length ? problems.join(" | ").slice(0, 1000) : null;
  if (run) {
    await supabase
      .from("nightly_runs")
      .update({ status, finished_at: new Date().toISOString(), summary, error })
      .eq("id", run.id);
    if (status === "failed") await maybeAlert(supabase, ownerId, run.id, error, env);
  }
  return { status, summary, error };
}

async function maybeAlert(supabase: SupabaseClient, ownerId: string, runId: string, error: string | null, env: Env) {
  const { data: latest } = await supabase
    .from("nightly_runs")
    .select("status, alerted_at")
    .eq("owner_id", ownerId)
    .order("started_at", { ascending: false })
    .limit(10);
  if (!latest || !shouldAlert(latest as RunRecord[]) || !env.resendKey) return;
  const { data: user } = await supabase.auth.admin.getUserById(ownerId);
  const to = user?.user?.email;
  if (!to) return;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.alertFrom || "Homegirl <onboarding@resend.dev>",
      to: [to],
      subject: "Homegirl's nightly run failed two nights in a row",
      text: `The last two nightly runs failed. The latest said:\n\n${error ?? "(no detail)"}\n\nThe Sources page has the details. You won't get another email about this until a run succeeds.`,
    }),
  });
  if (response.ok) await supabase.from("nightly_runs").update({ alerted_at: new Date().toISOString() }).eq("id", runId);
}
