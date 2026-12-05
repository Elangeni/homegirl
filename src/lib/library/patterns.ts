import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";

export { searchLibrary } from "./search";

export type LibraryEntry = {
  id: string;
  name: string;
  designer: string;
  patternNumber: string | null;
  category: string | null;
  audience: string | null;
  sizeRange: string | null;
  formats: string[];
  memberships: string[];
  firstAcquired: string | null;
  coverId: string | null;
};

type PatternRow = {
  id: string;
  name: string;
  pattern_number: string | null;
  category: string | null;
  audience: string | null;
  size_range: string | null;
  designers: { name: string } | null;
  copies: { format: string; acquisitions: { acquired_on: string | null; collection: string | null } | null }[];
  assets: { id: string; role: string; created_at: string }[];
};

/** The owner's library: one entry per pattern, with the formats and acquisitions behind it. */
export async function listLibrary(): Promise<LibraryEntry[]> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("patterns")
    .select(
      "id, name, pattern_number, category, audience, size_range, designers(name), copies(format, acquisitions(acquired_on, collection)), assets(id, role, created_at)",
    )
    .order("name");
  if (error) throw new Error(`Couldn't read the library: ${error.message}`);

  return (data as unknown as PatternRow[]).map((p) => {
    const dates = p.copies.map((c) => c.acquisitions?.acquired_on).filter((d): d is string => Boolean(d)).sort();
    return {
      id: p.id,
      name: p.name,
      designer: p.designers?.name ?? "",
      patternNumber: p.pattern_number,
      category: p.category,
      audience: p.audience,
      sizeRange: p.size_range,
      formats: [...new Set(p.copies.map((c) => c.format))].sort(),
      memberships: [...new Set(p.copies.map((c) => c.acquisitions?.collection).filter((c): c is string => Boolean(c)))],
      firstAcquired: dates[0] ?? null,
      coverId: p.assets.filter((a) => a.role === "cover").sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.id ?? null,
    };
  });
}

