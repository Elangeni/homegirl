/** Reads and writes pattern reviews through the signed-in owner's client, so row-level security applies. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Outcome } from "../outcome";
import { cleanReview, NO_REVIEW, type PatternReview } from "./review-model";

const COLUMN: Record<keyof PatternReview, string> = {
  rating: "rating",
  instructions: "instructions_rating",
  fit: "fit_rating",
  techniques: "techniques_rating",
  garment: "garment_rating",
  makeAgain: "make_again",
  review: "review",
  futureNotes: "future_notes",
  alterations: "alterations",
};
const FIELDS = Object.keys(COLUMN) as (keyof PatternReview)[];

export const REVIEW_COLUMNS = Object.values(COLUMN).join(", ");
export type ReviewRow = Record<string, unknown>;

/** One row per pattern, which the API may give as an object or a one-item list. */
export function reviewRow<T>(raw: T | T[] | null | undefined): T | null {
  return (Array.isArray(raw) ? raw[0] : raw) ?? null;
}

export function toReview(raw: ReviewRow | ReviewRow[] | null | undefined): PatternReview {
  const row = reviewRow(raw);
  if (!row) return NO_REVIEW;
  return Object.fromEntries(FIELDS.map((f) => [f, row[COLUMN[f]] ?? null])) as PatternReview;
}

/** Adds or edits a review. Only the parts given change; the rest stays as written. */
export async function saveReview(supabase: SupabaseClient, ownerId: string, patternId: string, input: unknown): Promise<Outcome> {
  const cleaned = cleanReview(input);
  if (!cleaned.ok) return cleaned;
  const changes = Object.fromEntries(Object.entries(cleaned.value).map(([f, v]) => [COLUMN[f as keyof PatternReview], v]));
  if (!Object.keys(changes).length) return { ok: true, value: undefined };
  const { error } = await supabase
    .from("pattern_reviews")
    .upsert({ pattern_id: patternId, owner_id: ownerId, ...changes }, { onConflict: "pattern_id" });
  // No such pattern, or not the owner's.
  if (error && ["23503", "42501", "22P02"].includes(error.code)) return { ok: false, error: "That pattern isn't in the library." };
  if (error) throw new Error(`Couldn't save your rating: ${error.message}`);
  return { ok: true, value: undefined };
}

/** Removes the rating and everything written with it. The pattern stays. */
export async function removeReview(supabase: SupabaseClient, patternId: string): Promise<Outcome> {
  const { error } = await supabase.from("pattern_reviews").delete().eq("pattern_id", patternId);
  if (error) throw new Error(`Couldn't remove your rating: ${error.message}`);
  return { ok: true, value: undefined };
}
