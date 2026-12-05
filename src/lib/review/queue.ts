import "server-only";
import { requireOwner } from "../auth";
import { MAX_FAILED_ATTEMPTS } from "../enrich/run";
import { enricherFor } from "../enrich/registry";
import { fieldSpec } from "../library/fields";
import { createSupabaseServerClient } from "../supabase/server";

/** How an item is answered: a single value, a product link, bundle contents, or a full title. */
export type ReviewShape = "value" | "link" | "names" | "name";

export type ReviewEntry = {
  id: string;
  subject: string;
  /** The pattern page, for items about a pattern. */
  patternId: string | null;
  field: string;
  fieldLabel: string;
  shape: ReviewShape;
  proposed: string | null;
  current: string | null;
  reason: string | null;
  /** Where the suggestion came from: a link when there is one. */
  sourceUrl: string | null;
  /** Choices for fields that take one (audience). */
  options: { value: string; label: string }[] | null;
};

export type MissingCover = { id: string; name: string; designer: string; reason: string };

const LABEL: Record<string, string> = {
  contents: "Bundle contents",
  title_as_bought: "Full title",
  product_url: "Product page",
};

function shapeOf(kind: string, field: string): ReviewShape {
  if (kind === "acquisition") return field === "contents" ? "names" : "name";
  return field === "product_url" ? "link" : "value";
}

/** Open review items, oldest first, with the pattern or purchase they're about. */
export async function listOpenReviewItems(): Promise<ReviewEntry[]> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data: items, error } = await supabase
    .from("review_items")
    .select("id, record_kind, record_id, field, proposed_value, reason, sources(kind, reference)")
    .eq("status", "open")
    .order("created_at");
  if (error) throw new Error(`Couldn't read the review queue: ${error.message}`);
  if (!items?.length) return [];

  const ids = (kind: string) => items.filter((i) => i.record_kind === kind).map((i) => i.record_id as string);
  const [patterns, acquisitions] = await Promise.all([
    ids("pattern").length
      ? supabase.from("patterns").select("*, designers(name)").in("id", ids("pattern"))
      : Promise.resolve({ data: [], error: null }),
    ids("acquisition").length
      ? supabase.from("acquisitions").select("id, title_as_bought, seller, sources(raw)").in("id", ids("acquisition"))
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (patterns.error) throw new Error(`Couldn't read patterns: ${patterns.error.message}`);
  if (acquisitions.error) throw new Error(`Couldn't read purchases: ${acquisitions.error.message}`);
  const patternById = new Map(((patterns.data ?? []) as Record<string, unknown>[]).map((p) => [p.id as string, p]));
  const acquisitionById = new Map(
    ((acquisitions.data ?? []) as { id: string; title_as_bought: string; sources: { raw: Record<string, string> | null } | null }[]).map(
      (a) => [a.id, a],
    ),
  );

  return items.map((i) => {
    const kind = i.record_kind as string;
    const field = i.field as string;
    const pattern = kind === "pattern" ? patternById.get(i.record_id as string) : undefined;
    const acquisition = kind === "acquisition" ? acquisitionById.get(i.record_id as string) : undefined;
    const designer = pattern
      ? (pattern.designers as { name: string } | null)?.name
      : acquisition?.sources?.raw?.brand;
    const name = (pattern?.name as string | undefined) ?? acquisition?.title_as_bought ?? "Unknown record";
    const source = i.sources as unknown as { kind: string; reference: string | null } | null;
    const reference = source?.reference;
    const spec = fieldSpec(field);
    return {
      id: i.id as string,
      subject: designer ? `${name} · ${designer}` : name,
      patternId: pattern ? (pattern.id as string) : null,
      field,
      fieldLabel: LABEL[field] ?? spec?.label ?? field,
      shape: shapeOf(kind, field),
      proposed: i.proposed_value == null ? null : String(i.proposed_value),
      current: pattern && field in pattern ? ((pattern[field] as string | null) ?? null) : null,
      reason: (i.reason as string | null) ?? null,
      sourceUrl: reference && /^https:\/\//.test(reference) ? reference : null,
      options: spec?.options ? [...spec.options] : null,
    };
  });
}

/**
 * Patterns that still have no cover after automatic lookup has done what it can:
 * their designer has no lookup, or it gave up after repeated misses. Not stored as
 * review items, so the list simply shrinks as covers are added.
 */
export async function listMissingCovers(): Promise<MissingCover[]> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("patterns")
    .select("id, name, product_url, designers(name, normalized_name), assets(role), field_values(field, origin, failed_attempts)")
    .order("name");
  if (error) throw new Error(`Couldn't read the library: ${error.message}`);
  type Row = {
    id: string;
    name: string;
    product_url: string | null;
    designers: { name: string; normalized_name: string } | null;
    assets: { role: string }[];
    field_values: { field: string; origin: string | null; failed_attempts: number }[];
  };
  const missing: MissingCover[] = [];
  for (const p of (data ?? []) as unknown as Row[]) {
    if (p.assets.some((a) => a.role === "cover")) continue;
    const fv = (field: string) => p.field_values.find((f) => f.field === field);
    if (fv("cover")?.origin === "manual") continue; // removed on purpose
    const link = fv("product_url");
    let reason: string | null = null;
    if (p.product_url) reason = "The product page had no image to use.";
    else if (!enricherFor(p.designers?.normalized_name ?? "")) reason = "This designer's site isn't looked up automatically.";
    else if (link?.origin === "manual") reason = "The product link was cleared by hand.";
    else if ((link?.failed_attempts ?? 0) >= MAX_FAILED_ATTEMPTS) reason = "Not found on the designer's site.";
    if (reason) missing.push({ id: p.id, name: p.name, designer: p.designers?.name ?? "", reason });
  }
  return missing;
}
