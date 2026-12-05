import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";

export type ReviewEntry = { id: string; subject: string; field: string; proposed: string | null; reason: string | null };

const FIELD_LABEL: Record<string, string> = {
  contents: "Bundle contents",
  title_as_bought: "Title",
  size_range: "Size range",
  category: "Category",
  audience: "Audience",
};

/** Open review items, oldest first, with the pattern or acquisition they're about. */
export async function listOpenReviewItems(): Promise<ReviewEntry[]> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data: items, error } = await supabase
    .from("review_items")
    .select("id, record_kind, record_id, field, proposed_value, reason")
    .eq("status", "open")
    .order("created_at");
  if (error) throw new Error(`Couldn't read the review queue: ${error.message}`);
  if (!items?.length) return [];

  const ids = (kind: string) => items.filter((i) => i.record_kind === kind).map((i) => i.record_id as string);
  const [patterns, acquisitions] = await Promise.all([
    ids("pattern").length
      ? supabase.from("patterns").select("id, name").in("id", ids("pattern"))
      : Promise.resolve({ data: [] }),
    ids("acquisition").length
      ? supabase.from("acquisitions").select("id, title_as_bought").in("id", ids("acquisition"))
      : Promise.resolve({ data: [] }),
  ]);
  const names = new Map<string, string>([
    ...((patterns.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name] as const),
    ...((acquisitions.data ?? []) as { id: string; title_as_bought: string }[]).map((a) => [a.id, a.title_as_bought] as const),
  ]);

  return items.map((i) => ({
    id: i.id as string,
    subject: names.get(i.record_id as string) ?? "Unknown record",
    field: FIELD_LABEL[i.field as string] ?? (i.field as string),
    proposed: i.proposed_value == null ? null : String(i.proposed_value),
    reason: (i.reason as string | null) ?? null,
  }));
}
