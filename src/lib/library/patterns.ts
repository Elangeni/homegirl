import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";

import type { BrowseEntry } from "./browse";
import { reviewRow } from "./reviews";

export type LibraryEntry = BrowseEntry;

type PatternRow = {
  id: string;
  name: string;
  craft: BrowseEntry["craft"];
  pattern_number: string | null;
  category: string | null;
  audience: string | null;
  size_range: string | null;
  favorite: boolean;
  created_at: string;
  designers: { name: string } | null;
  copies: { format: string; acquisitions: { acquired_on: string | null; collection: string | null } | null }[];
  assets: { id: string; role: string; created_at: string }[];
  pattern_reviews: ReviewSummary | ReviewSummary[] | null;
};
type ReviewSummary = { rating: number | null; make_again: BrowseEntry["makeAgain"] };

function newest(assets: PatternRow["assets"], role: string) {
  return assets.filter((a) => a.role === role).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.id ?? null;
}

/** The owner's library: one entry per pattern, with the formats and acquisitions behind it. */
export async function listLibrary(): Promise<LibraryEntry[]> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("patterns")
    .select(
      "id, name, craft, pattern_number, category, audience, size_range, favorite, created_at, designers(name), copies(format, acquisitions(acquired_on, collection)), assets(id, role, created_at), pattern_reviews(rating, make_again)",
    )
    .order("name");
  if (error) throw new Error(`Couldn't read the library: ${error.message}`);

  return (data as unknown as PatternRow[]).map((p) => {
    const dates = p.copies.map((c) => c.acquisitions?.acquired_on).filter((d): d is string => Boolean(d)).sort();
    const review = reviewRow(p.pattern_reviews);
    return {
      id: p.id,
      name: p.name,
      craft: p.craft,
      designer: p.designers?.name ?? "",
      patternNumber: p.pattern_number,
      category: p.category,
      audience: p.audience,
      sizeRange: p.size_range,
      formats: [...new Set(p.copies.map((c) => c.format))].sort(),
      memberships: [...new Set(p.copies.map((c) => c.acquisitions?.collection).filter((c): c is string => Boolean(c)))],
      firstAcquired: dates[0] ?? null,
      createdAt: p.created_at,
      favorite: p.favorite,
      rating: review?.rating ?? null,
      makeAgain: review?.make_again ?? null,
      coverId: newest(p.assets, "cover"),
      lineDrawingId: newest(p.assets, "line_drawing"),
    };
  });
}
