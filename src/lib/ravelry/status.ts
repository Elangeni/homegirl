import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { ravelryCredentialsFromEnv } from "./client";
import type { RavelrySyncSummary } from "./sync";

export type RavelryStatus = {
  configured: boolean;
  /** Ravelry library items filed so far. */
  filed: number;
  /** Library entries that came from Ravelry (have a Ravelry pattern ID). */
  patterns: number;
  lastRun: { at: string; summary: RavelrySyncSummary | null; error: string | null } | null;
};

/** What the Sources page shows about the Ravelry sync. Counts only. */
export async function ravelryStatus(): Promise<RavelryStatus | null> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const [filed, patterns, nightly] = await Promise.all([
    supabase.from("sources").select("id", { count: "exact", head: true }).eq("owner_id", owner.id).eq("kind", "ravelry"),
    supabase.from("patterns").select("id", { count: "exact", head: true }).eq("owner_id", owner.id).not("ravelry_pattern_id", "is", null),
    supabase
      .from("nightly_runs")
      .select("started_at, summary, error")
      .eq("owner_id", owner.id)
      .order("started_at", { ascending: false })
      .limit(1),
  ]);
  const last = nightly.data?.[0] as { started_at: string; summary: { ravelry?: RavelrySyncSummary | null } | null; error: string | null } | undefined;
  const ravelryError = last?.error?.split(" | ").find((e) => e.startsWith("Ravelry:")) ?? null;
  return {
    configured: Boolean(ravelryCredentialsFromEnv()),
    filed: filed.count ?? 0,
    patterns: patterns.count ?? 0,
    lastRun: last && (last.summary?.ravelry || ravelryError) ? { at: last.started_at, summary: last.summary?.ravelry ?? null, error: ravelryError } : null,
  };
}
