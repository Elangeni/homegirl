import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { lookupState, type LookupState } from "./run";

export type RunRow = {
  id: string;
  trigger: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  processed: number;
  matched: number;
  not_found: number;
  covers: number;
  line_drawings: number;
  image_failures: number;
  remaining: number | null;
  blocked: Record<string, string>;
  error: string | null;
};

export type EnrichmentStatus = {
  total: number;
  withCover: number;
  withLineDrawing: number;
  states: Record<LookupState, number>;
  lastSuccess: RunRow | null;
  lastScheduled: RunRow | null;
  recent: RunRow[];
};

/** Everything the Sources page needs to show whether enrichment is working. */
export async function enrichmentStatus(): Promise<EnrichmentStatus | null> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const [patterns, assets, review, runs] = await Promise.all([
    supabase.from("patterns").select("id, product_url, designers(normalized_name), field_values(field, origin, failed_attempts, updated_at)"),
    supabase.from("assets").select("pattern_id, role"),
    supabase.from("review_items").select("record_id").eq("field", "product_url").eq("status", "open"),
    supabase.from("enrichment_runs").select("*").order("started_at", { ascending: false }).limit(40),
  ]);
  for (const r of [patterns, assets, review]) if (r.error) throw new Error(`Couldn't read enrichment status: ${r.error.message}`);
  // Before the migration runs, the runs table doesn't exist yet: show counts without history.
  const runRows = runs.error ? [] : ((runs.data ?? []) as RunRow[]);

  const inReview = new Set((review.data ?? []).map((r) => r.record_id as string));
  const states = { linked: 0, due: 0, retry_later: 0, gave_up: 0, in_review: 0, manual: 0, unsupported: 0 } as Record<LookupState, number>;
  const now = Date.now();
  type Row = Parameters<typeof lookupState>[0] & { id: string };
  for (const p of (patterns.data ?? []) as unknown as Row[]) states[lookupState(p, inReview.has(p.id), now)] += 1;
  const roles = (role: string) => new Set((assets.data ?? []).filter((a) => a.role === role).map((a) => a.pattern_id)).size;
  return {
    total: patterns.data?.length ?? 0,
    withCover: roles("cover"),
    withLineDrawing: roles("line_drawing"),
    states,
    lastSuccess: runRows.find((r) => r.status === "done") ?? null,
    lastScheduled: runRows.find((r) => r.trigger === "scheduled") ?? null,
    recent: runRows.slice(0, 8),
  };
}
