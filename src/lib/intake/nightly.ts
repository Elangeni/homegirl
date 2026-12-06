/**
 * The nightly run: intake first (so tonight's purchases are in the library), then the
 * Ravelry library sync, then enrichment (so they get covers by morning). Each run is logged in nightly_runs.
 * If it fails two nights in a row, the owner gets one email, and no more until a
 * night succeeds again.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PoliteFetcher } from "../enrich/http";
import { recordedBatch } from "../enrich/run";
import { RavelryClient, ravelryCredentialsFromEnv } from "../ravelry/client";
import { syncRavelry, type RavelrySyncSummary } from "../ravelry/sync";
import { capFromEnv, modelCallFromEnv } from "./fallback";
import { processIntake, type IntakeSummary } from "./pipeline";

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
  intake: IntakeSummary | null;
  /** Null when Ravelry isn't set up or the sync failed (see the run's error). */
  ravelry?: RavelrySyncSummary | null;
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
    intake: null,
    ravelry: null,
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
    summary.intake = await processIntake(supabase, ownerId, {
      budgetMs: Math.min(60_000, env.budgetMs / 3),
      resendKey: env.resendKey,
      modelCall: modelCallFromEnv(),
      capUsd: capFromEnv(),
    });
    if (summary.intake.failed)
      problems.push(`${summary.intake.failed} intake step(s) failed: ${summary.intake.errors.slice(0, 3).join("; ")}`);
  } catch (error) {
    problems.push(`Intake: ${error instanceof Error ? error.message : "failed"}`);
  }

  const ravelry = ravelryCredentialsFromEnv();
  if (ravelry) {
    try {
      summary.ravelry = await syncRavelry(supabase, ownerId, {
        client: new RavelryClient(ravelry),
        imageFetcher: new PoliteFetcher(),
        budgetMs: Math.min(90_000, env.budgetMs / 3),
      });
    } catch (error) {
      problems.push(`Ravelry: ${error instanceof Error ? error.message : "failed"}`);
    }
  }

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
