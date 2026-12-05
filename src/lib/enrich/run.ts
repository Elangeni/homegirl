/**
 * Backfill runner: enriches the next few library patterns within a time budget, so
 * each call fits comfortably in one request. Called repeatedly until nothing is left.
 *
 * A pattern is due when its designer has an enricher, it has no product link yet,
 * the link wasn't cleared by hand, it has failed fewer than 3 times, and no suggested
 * match is already waiting in review. A miss is retried no sooner than the next day.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyLookup, type EnrichablePattern } from "./apply";
import { PoliteFetcher } from "./http";
import { ENRICHERS, enricherFor } from "./registry";

export const MAX_FAILED_ATTEMPTS = 3;
const RETRY_AFTER_MS = 20 * 60 * 60 * 1000;

export type BatchSummary = {
  processed: number;
  matched: number;
  suggested: number;
  notFound: number;
  fieldsFilled: number;
  covers: number;
  lineDrawings: number;
  imageFailures: number;
  reviewItems: number;
  /** Sites that refused this run, by enricher label, with the reason. */
  blocked: Record<string, string>;
  /** Patterns still due whose sites didn't refuse. */
  remaining: number;
};

export type LookupState = "linked" | "due" | "retry_later" | "gave_up" | "in_review" | "manual" | "unsupported";

/** Where a pattern stands with automatic lookup. Pure, shared by the runner and the Sources page. */
export function lookupState(
  p: {
    product_url: string | null;
    designers: { normalized_name: string } | null;
    field_values: { field: string; origin: string | null; failed_attempts: number; updated_at: string }[];
  },
  inReview: boolean,
  now: number,
): LookupState {
  if (p.product_url) return "linked";
  const key = p.designers?.normalized_name;
  if (!key || !enricherFor(key)) return "unsupported";
  if (inReview) return "in_review";
  const fv = p.field_values.find((f) => f.field === "product_url");
  if (fv?.origin === "manual") return "manual";
  if ((fv?.failed_attempts ?? 0) >= MAX_FAILED_ATTEMPTS) return "gave_up";
  // A miss is retried on a later day, not again in the same run.
  if (fv?.failed_attempts && Date.parse(fv.updated_at) > now - RETRY_AFTER_MS) return "retry_later";
  return "due";
}

type Row = EnrichablePattern & {
  pattern_number: string | null;
  designers: { normalized_name: string } | null;
  field_values: { field: string; origin: string | null; failed_attempts: number; updated_at: string }[];
};

const ORDER = new Map(ENRICHERS.map(([key], index) => [key, index]));

export async function enrichBatch(
  supabase: SupabaseClient,
  ownerId: string,
  {
    budgetMs = 40_000,
    maxPatterns = 15,
    maxPerDesigner = Infinity,
  }: { budgetMs?: number; maxPatterns?: number; /** For sampling across designers. */ maxPerDesigner?: number } = {},
): Promise<BatchSummary> {
  const started = Date.now();
  const summary: BatchSummary = {
    processed: 0,
    matched: 0,
    suggested: 0,
    notFound: 0,
    fieldsFilled: 0,
    covers: 0,
    lineDrawings: 0,
    imageFailures: 0,
    reviewItems: 0,
    blocked: {},
    remaining: 0,
  };

  const [patterns, waiting] = await Promise.all([
    supabase
      .from("patterns")
      .select(
        "id, name, pattern_number, category, audience, size_range, description, product_url, fabric_type, suggested_fabrics, designers(normalized_name), field_values(field, origin, failed_attempts, updated_at)",
      )
      .is("product_url", null),
    supabase.from("review_items").select("record_id").eq("field", "product_url").eq("status", "open"),
  ]);
  if (patterns.error) throw new Error(`Couldn't read the library: ${patterns.error.message}`);
  if (waiting.error) throw new Error(`Couldn't read the review queue: ${waiting.error.message}`);
  const inReview = new Set((waiting.data ?? []).map((r) => r.record_id as string));

  const due = ((patterns.data ?? []) as unknown as Row[])
    .filter((p) => lookupState(p, inReview.has(p.id), started) === "due")
    .sort(
      (a, b) =>
        (ORDER.get(a.designers!.normalized_name) ?? 99) - (ORDER.get(b.designers!.normalized_name) ?? 99) ||
        a.name.localeCompare(b.name),
    );

  const fetcher = new PoliteFetcher();
  const blockedKeys = new Set<string>();
  const done = new Set<string>();
  const perDesigner = new Map<string, number>();

  for (const pattern of due) {
    if (summary.processed >= maxPatterns || Date.now() - started > budgetMs) break;
    const key = pattern.designers!.normalized_name;
    if (blockedKeys.has(key) || (perDesigner.get(key) ?? 0) >= maxPerDesigner) continue;
    perDesigner.set(key, (perDesigner.get(key) ?? 0) + 1);
    const enricher = enricherFor(key)!;

    const result = await enricher.lookup(
      { name: pattern.name, designerKey: key, patternNumber: pattern.pattern_number, audience: pattern.audience as "adult" | "kids" | null },
      fetcher,
    );
    const outcome = await applyLookup(supabase, fetcher, ownerId, pattern, result);

    if (outcome.kind === "blocked") {
      // One refusal is enough: skip this site's other patterns until the next run.
      for (const [k, e] of ENRICHERS) if (e === enricher) blockedKeys.add(k);
      summary.blocked[enricher.label] = outcome.detail ?? "Refused.";
      continue;
    }
    done.add(pattern.id);
    summary.processed += 1;
    if (outcome.kind === "match") summary.matched += 1;
    if (outcome.kind === "candidate") summary.suggested += 1;
    if (outcome.kind === "not_found") summary.notFound += 1;
    summary.fieldsFilled += outcome.fieldsFilled;
    summary.reviewItems += outcome.reviewItems;
    if (outcome.cover) summary.covers += 1;
    if (outcome.lineDrawing) summary.lineDrawings += 1;
    summary.imageFailures += outcome.imageFailures;
  }

  summary.remaining = due.filter((p) => !done.has(p.id) && !blockedKeys.has(p.designers!.normalized_name)).length;
  return summary;
}

export type RunTrigger = "manual" | "scheduled" | "backfill";

/**
 * One recorded batch: writes a row to enrichment_runs before and after, so the Sources
 * page shows what ran, what it found and what failed. Safe to stop at any point; the
 * next run carries on from the library's state.
 */
export async function recordedBatch(
  supabase: SupabaseClient,
  ownerId: string,
  trigger: RunTrigger,
  options?: Parameters<typeof enrichBatch>[2],
): Promise<BatchSummary> {
  const started = await supabase.from("enrichment_runs").insert({ owner_id: ownerId, trigger }).select("id").single();
  if (started.error) throw new Error(`Couldn't record the run: ${started.error.message}`);
  const runId = (started.data as { id: string }).id;
  try {
    const s = await enrichBatch(supabase, ownerId, options);
    await supabase
      .from("enrichment_runs")
      .update({
        status: "done",
        finished_at: new Date().toISOString(),
        processed: s.processed,
        matched: s.matched,
        suggested: s.suggested,
        not_found: s.notFound,
        fields_filled: s.fieldsFilled,
        covers: s.covers,
        line_drawings: s.lineDrawings,
        image_failures: s.imageFailures,
        review_items: s.reviewItems,
        remaining: s.remaining,
        blocked: s.blocked,
      })
      .eq("id", runId);
    return s;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await supabase
      .from("enrichment_runs")
      .update({ status: "failed", finished_at: new Date().toISOString(), error: message.slice(0, 500) })
      .eq("id", runId);
    throw error;
  }
}
