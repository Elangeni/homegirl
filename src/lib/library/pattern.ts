import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { listPatternProjects, type PatternProject } from "../projects/patterns";
import type { Craft } from "./fields";
import type { PatternReview } from "./review-model";
import { REVIEW_COLUMNS, toReview, type ReviewRow } from "./reviews";

export type Origin = "source" | "inferred" | "manual";

export type PatternDetail = {
  id: string;
  craft: Craft;
  /** Every editable value, keyed by field name ("designer" is the designer's name). */
  values: Record<string, string | null>;
  /** Where each value came from, when known. */
  origins: Record<string, Origin>;
  coverId: string | null;
  lineDrawingId: string | null;
  acquisitions: {
    id: string;
    title: string;
    acquiredOn: string | null;
    method: string;
    collection: string | null;
    formats: string[];
    receiptUrl: string | null;
  }[];
  resources: { id: string; kind: string; title: string | null; location: string | null }[];
  openReviewItems: number;
  /** What the owner thinks of it; every part may be null. */
  review: PatternReview;
  /** Every project that uses this pattern, archived ones included. */
  projects: PatternProject[];
};

type Row = {
  id: string;
  craft: Craft;
  designers: { name: string } | null;
  field_values: { field: string; origin: Origin | null }[];
  assets: { id: string; role: string; created_at: string }[];
  copies: {
    format: string;
    acquisitions: {
      id: string;
      title_as_bought: string;
      acquired_on: string | null;
      method: string;
      collection: string | null;
      sources: { kind: string; reference: string | null } | null;
    } | null;
  }[];
  resources: { id: string; kind: string; title: string | null; location: string | null }[];
  pattern_reviews: ReviewRow | ReviewRow[] | null;
} & Record<string, unknown>;

const VALUE_COLUMNS = [
  "name",
  "craft",
  "pattern_number",
  "category",
  "audience",
  "size_range",
  "description",
  "product_url",
  "fabric_type",
  "suggested_fabrics",
  "yarn_weight",
  "yardage",
  "gauge",
  "needle_sizes",
  "hook_sizes",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only web links are shown as receipt links (seed rows point at the Gmail message). */
function receiptLink(source: { kind: string; reference: string | null } | null) {
  const ref = source?.reference;
  return ref && /^https:\/\//.test(ref) ? ref : null;
}

function newest(assets: Row["assets"], role: string) {
  return assets.filter((a) => a.role === role).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.id ?? null;
}

export async function getPattern(id: string): Promise<PatternDetail | null> {
  await requireOwner();
  if (!UUID.test(id)) return null;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const [{ data, error }, review, projects] = await Promise.all([
    supabase
      .from("patterns")
      .select(
        `id, ${VALUE_COLUMNS.join(", ")}, designers(name), field_values(field, origin), assets(id, role, created_at),
         copies(format, acquisitions(id, title_as_bought, acquired_on, method, collection, sources(kind, reference))),
         resources(id, kind, title, location), pattern_reviews(${REVIEW_COLUMNS})`,
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.from("review_items").select("id", { count: "exact", head: true }).eq("record_id", id).eq("status", "open"),
    listPatternProjects(supabase, id),
  ]);
  if (error) throw new Error(`Couldn't read the pattern: ${error.message}`);
  if (!data) return null;
  const row = data as unknown as Row;

  const values: Record<string, string | null> = { designer: row.designers?.name ?? null };
  for (const column of VALUE_COLUMNS) values[column] = (row[column] as string | null) ?? null;
  const origins: Record<string, Origin> = {};
  for (const fv of row.field_values) if (fv.origin) origins[fv.field] = fv.origin;

  const byAcquisition = new Map<string, PatternDetail["acquisitions"][number]>();
  for (const copy of row.copies) {
    const a = copy.acquisitions;
    if (!a) continue;
    const entry = byAcquisition.get(a.id) ?? {
      id: a.id,
      title: a.title_as_bought,
      acquiredOn: a.acquired_on,
      method: a.method,
      collection: a.collection,
      formats: [],
      receiptUrl: receiptLink(a.sources),
    };
    if (!entry.formats.includes(copy.format)) entry.formats.push(copy.format);
    byAcquisition.set(a.id, entry);
  }

  return {
    id: row.id,
    craft: row.craft,
    values,
    origins,
    coverId: newest(row.assets, "cover"),
    lineDrawingId: newest(row.assets, "line_drawing"),
    acquisitions: [...byAcquisition.values()].sort((a, b) => (a.acquiredOn ?? "").localeCompare(b.acquiredOn ?? "")),
    resources: row.resources,
    openReviewItems: review.count ?? 0,
    review: toReview(row.pattern_reviews),
    projects,
  };
}

/** Names already in use, offered as suggestions while editing. */
export async function listEditChoices(): Promise<{ designers: string[]; categories: string[] }> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { designers: [], categories: [] };
  const [designers, categories] = await Promise.all([
    supabase.from("designers").select("name").order("name"),
    supabase.from("patterns").select("category").not("category", "is", null),
  ]);
  if (designers.error) throw new Error(`Couldn't read designers: ${designers.error.message}`);
  if (categories.error) throw new Error(`Couldn't read categories: ${categories.error.message}`);
  return {
    designers: (designers.data ?? []).map((d) => d.name as string),
    categories: [...new Set((categories.data ?? []).map((c) => c.category as string))].sort(),
  };
}
