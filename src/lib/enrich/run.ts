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
  reviewItems: number;
  /** Sites that refused this run, by enricher label, with the reason. */
  blocked: Record<string, string>;
  /** Patterns still due whose sites didn't refuse. */
  remaining: number;
};

type Row = EnrichablePattern & {
  pattern_number: string | null;
  designers: { normalized_name: string } | null;
  field_values: { field: string; origin: string | null; failed_attempts: number; updated_at: string }[];
};

const ORDER = new Map(ENRICHERS.map(([key], index) => [key, index]));

export async function enrichBatch(
  supabase: SupabaseClient,
  ownerId: string,
  { budgetMs = 40_000, maxPatterns = 15 }: { budgetMs?: number; maxPatterns?: number } = {},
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
    .filter((p) => {
      const key = p.designers?.normalized_name;
      if (!key || !enricherFor(key) || inReview.has(p.id)) return false;
      const fv = p.field_values.find((f) => f.field === "product_url");
      if (fv?.origin === "manual" || (fv?.failed_attempts ?? 0) >= MAX_FAILED_ATTEMPTS) return false;
      // A miss is retried on a later day, not again in the same run.
      return !(fv?.failed_attempts && Date.parse(fv.updated_at) > started - RETRY_AFTER_MS);
    })
    .sort(
      (a, b) =>
        (ORDER.get(a.designers!.normalized_name) ?? 99) - (ORDER.get(b.designers!.normalized_name) ?? 99) ||
        a.name.localeCompare(b.name),
    );

  const fetcher = new PoliteFetcher();
  const blockedKeys = new Set<string>();
  const done = new Set<string>();

  for (const pattern of due) {
    if (summary.processed >= maxPatterns || Date.now() - started > budgetMs) break;
    const key = pattern.designers!.normalized_name;
    if (blockedKeys.has(key)) continue;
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
  }

  summary.remaining = due.filter((p) => !done.has(p.id) && !blockedKeys.has(p.designers!.normalized_name)).length;
  return summary;
}
