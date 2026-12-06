/**
 * Writes an enrichment lookup into the library, following the spec's confidence rules:
 * - A designer-page match fills blank fields silently, with the page saved as their source.
 * - Manual values are never touched. Values from other sources aren't overwritten either;
 *   a different size range goes to review, a different category is left alone.
 * - A near match becomes a review item; nothing is filled until the owner confirms it.
 * - Images are copied into private storage once per pattern and role, keyed by content hash,
 *   unless the owner chose or removed that image by hand.
 * - A suggestion the owner already dismissed counts as a miss, so it isn't looked up forever.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { proposedHash } from "../seed/write";
import type { PoliteFetcher } from "./http";
import { normalizeUrl } from "./text";
import type { LookupResult, ProductDetails } from "./types";

export const BUCKET = "pattern-images";
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

export type EnrichablePattern = {
  id: string;
  name: string;
  category: string | null;
  audience: string | null;
  size_range: string | null;
  description: string | null;
  product_url: string | null;
  fabric_type: string | null;
  suggested_fabrics: string | null;
};

export type ApplyOutcome = {
  kind: LookupResult["kind"];
  detail?: string;
  fieldsFilled: number;
  reviewItems: number;
  cover: boolean;
  lineDrawing: boolean;
  /** Images the page named that couldn't be fetched or stored. */
  imageFailures: number;
};

type Column = "product_url" | "description" | "category" | "audience" | "size_range" | "fabric_type" | "suggested_fabrics";
export type FieldValue = { field: string; origin: string | null; source_id: string | null; failed_attempts: number };

function fail(what: string, error: { message: string } | null) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

async function addReview(
  supabase: SupabaseClient,
  ownerId: string,
  patternId: string,
  field: string,
  value: string,
  reason: string,
  sourceId: string | null,
) {
  const { data, error } = await supabase
    .from("review_items")
    .upsert(
      {
        owner_id: ownerId,
        record_kind: "pattern",
        record_id: patternId,
        field,
        proposed_value: value,
        proposed_hash: proposedHash(value),
        reason,
        source_id: sourceId,
      },
      { onConflict: "owner_id,record_kind,record_id,field,proposed_hash", ignoreDuplicates: true },
    )
    .select("id");
  fail("save a review item", error);
  return data?.length ?? 0;
}

export async function storeImage(
  supabase: SupabaseClient,
  fetcher: PoliteFetcher,
  ownerId: string,
  patternId: string,
  role: "cover" | "line_drawing",
  url: string,
  sourceId: string,
  fvs: Map<string, FieldValue>,
): Promise<"stored" | "skipped" | "failed"> {
  if (fvs.get(role)?.origin === "manual") return "skipped";
  const existing = await supabase.from("assets").select("id").eq("pattern_id", patternId).eq("role", role).limit(1);
  fail("read images", existing.error);
  if (existing.data?.length) return "skipped"; // one image per role; a better one is a manual choice

  const image = await fetcher.get(url, "image/*");
  if (!image.ok) return "failed";
  const type = image.contentType.split(";")[0].trim().toLowerCase();
  const ext = IMAGE_TYPES[type];
  if (!ext || image.body.byteLength > MAX_IMAGE_BYTES) return "failed";

  const hash = createHash("sha256").update(new Uint8Array(image.body)).digest("hex");
  const path = `${ownerId}/${patternId}/${role}-${hash.slice(0, 16)}.${ext}`;
  const upload = await supabase.storage.from(BUCKET).upload(path, image.body, { contentType: type, upsert: true });
  fail("store an image", upload.error);
  const { error } = await supabase.from("assets").upsert(
    { owner_id: ownerId, pattern_id: patternId, role, storage_path: path, source_id: sourceId, source_url: url, content_hash: hash },
    { onConflict: "pattern_id,role,content_hash", ignoreDuplicates: true },
  );
  fail("save an image record", error);
  return "stored";
}

async function recordAttempt(supabase: SupabaseClient, ownerId: string, pattern: EnrichablePattern, fv: FieldValue | undefined) {
  const { error } = await supabase.from("field_values").upsert(
    {
      owner_id: ownerId,
      pattern_id: pattern.id,
      field: "product_url",
      origin: fv?.origin ?? null,
      source_id: fv?.source_id ?? null,
      failed_attempts: (fv?.failed_attempts ?? 0) + 1,
    },
    { onConflict: "pattern_id,field" },
  );
  fail("record the attempt", error);
}

export async function applyLookup(
  supabase: SupabaseClient,
  fetcher: PoliteFetcher,
  ownerId: string,
  pattern: EnrichablePattern,
  result: LookupResult,
): Promise<ApplyOutcome> {
  const outcome: ApplyOutcome = {
    kind: result.kind,
    fieldsFilled: 0,
    reviewItems: 0,
    cover: false,
    lineDrawing: false,
    imageFailures: 0,
  };
  const fvResult = await supabase.from("field_values").select("field, origin, source_id, failed_attempts").eq("pattern_id", pattern.id);
  fail("read field provenance", fvResult.error);
  const fvs = new Map(((fvResult.data ?? []) as FieldValue[]).map((f) => [f.field, f]));

  if (result.kind === "blocked") return { ...outcome, detail: result.detail }; // not the pattern's fault: no attempt counted
  if (result.kind === "not_found") {
    await recordAttempt(supabase, ownerId, pattern, fvs.get("product_url"));
    return { ...outcome, detail: result.detail };
  }
  if (result.kind === "candidate") {
    const added = await addReview(
      supabase,
      ownerId,
      pattern.id,
      "product_url",
      result.url,
      `Possible match on the designer's site: “${result.title}”. Confirm it to fill in the details.`,
      null,
    );
    // Already asked and dismissed: treat it as a miss so retries run out.
    if (!added) await recordAttempt(supabase, ownerId, pattern, fvs.get("product_url"));
    return { ...outcome, reviewItems: added };
  }

  const product: ProductDetails = result.product;
  const source = await supabase
    .from("sources")
    .upsert(
      {
        owner_id: ownerId,
        kind: "product_page",
        external_id: normalizeUrl(product.url),
        reference: product.url,
        raw: product,
        fetched_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,kind,external_id" },
    )
    .select("id")
    .single();
  fail("save the product page", source.error);
  const sourceId = (source.data as { id: string }).id;

  const proposed: Record<Column, string | null> = {
    product_url: product.url,
    description: product.description,
    category: product.category,
    audience: product.audience,
    size_range: product.sizeRange,
    fabric_type: product.fabricType,
    suggested_fabrics: product.suggestedFabrics,
  };
  const changes: Partial<Record<Column, string>> = {};
  for (const [column, value] of Object.entries(proposed) as [Column, string | null][]) {
    if (!value) continue;
    const fv = fvs.get(column);
    if (fv?.origin === "manual") continue;
    const current = pattern[column];
    if (current === value) continue;
    if (current == null || fv?.source_id === sourceId) {
      changes[column] = value;
    } else if (column === "size_range") {
      outcome.reviewItems += await addReview(
        supabase,
        ownerId,
        pattern.id,
        "size_range",
        value,
        "The designer's page lists a different size range.",
        sourceId,
      );
    }
  }
  if (!product.category && product.categoryRaw && pattern.category == null && fvs.get("category")?.origin !== "manual") {
    outcome.reviewItems += await addReview(
      supabase,
      ownerId,
      pattern.id,
      "category",
      product.categoryRaw,
      "The designer's category doesn't match a library category.",
      sourceId,
    );
  }

  if (Object.keys(changes).length) {
    const { error } = await supabase.from("patterns").update(changes).eq("id", pattern.id);
    fail(`update ${pattern.name}`, error);
    const { error: fvError } = await supabase.from("field_values").upsert(
      Object.keys(changes).map((field) => ({
        owner_id: ownerId,
        pattern_id: pattern.id,
        field,
        origin: "source",
        source_id: sourceId,
        confidence: null,
        failed_attempts: 0,
      })),
      { onConflict: "pattern_id,field" },
    );
    fail("save field provenance", fvError);
    outcome.fieldsFilled = Object.keys(changes).length;
  }

  for (const [role, url] of [["cover", product.coverUrl], ["line_drawing", product.lineDrawingUrl]] as const) {
    if (!url) continue;
    const stored = await storeImage(supabase, fetcher, ownerId, pattern.id, role, url, sourceId, fvs);
    if (stored === "failed") outcome.imageFailures += 1;
    if (stored === "stored") outcome[role === "cover" ? "cover" : "lineDrawing"] = true;
  }
  return outcome;
}
