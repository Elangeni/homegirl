/**
 * Patterns added and edited by hand. Every typed value is recorded as a manual value in field_values,
 * which enrichment and imports never overwrite. Clearing a field is a manual value too.
 *
 * - Designer: matched by name or alias, created only when no designer matches.
 * - Name and designer changes are also saved as aliases, so later imports find this entry.
 * - A hand-set product link is read like a confirmed match: blank fields and a missing
 *   cover are filled from the page, nothing the owner set is touched.
 * - Uniqueness (designer + name, designer + number) is left to the database constraints.
 *
 * Takes the signed-in owner's client, so row-level security applies throughout.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyLookup, BUCKET, IMAGE_TYPES, MAX_IMAGE_BYTES, type EnrichablePattern } from "../enrich/apply";
import { PoliteFetcher } from "../enrich/http";
import { enricherForUrl } from "../enrich/registry";
import { normalizeKey } from "../keys";
import { cleanFieldValue, fieldSpec, type Craft } from "./fields";

export type EditResult = { ok: true; note?: string } | { ok: false; error: string };

type DbError = { message: string; code?: string } | null;

export const PATTERN_COLUMNS =
  "id, name, craft, designer_id, pattern_number, category, audience, size_range, description, product_url, fabric_type, suggested_fabrics";

type PatternRow = EnrichablePattern & { craft: Craft; designer_id: string; pattern_number: string | null };

function fail(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

async function readPattern(supabase: SupabaseClient, patternId: string): Promise<PatternRow | null> {
  const { data, error } = await supabase.from("patterns").select(PATTERN_COLUMNS).eq("id", patternId).maybeSingle();
  fail("read the pattern", error);
  return (data as PatternRow | null) ?? null;
}

/** The designer with this name or alias, created if none matches. */
export async function findOrCreateDesigner(
  supabase: SupabaseClient,
  ownerId: string,
  name: string,
  craft: Craft,
): Promise<{ id: string; name: string }> {
  const key = normalizeKey(name);
  const { data, error } = await supabase.from("designers").select("id, name, normalized_name, aliases, crafts");
  fail("read designers", error);
  const rows = (data ?? []) as { id: string; name: string; normalized_name: string; aliases: string[]; crafts: string[] }[];
  const hit = rows.find((d) => d.normalized_name === key) ?? rows.find((d) => d.aliases.some((a) => normalizeKey(a) === key));
  if (hit) {
    if (!hit.crafts.includes(craft)) {
      const { error: craftError } = await supabase.from("designers").update({ crafts: [...hit.crafts, craft] }).eq("id", hit.id);
      fail("update the designer", craftError);
    }
    return { id: hit.id, name: hit.name };
  }
  const { error: insertError } = await supabase
    .from("designers")
    .upsert({ owner_id: ownerId, name, aliases: [name], crafts: [craft] }, { onConflict: "owner_id,normalized_name", ignoreDuplicates: true });
  fail("save the designer", insertError);
  const created = await supabase.from("designers").select("id, name").eq("normalized_name", key).single();
  fail("read the designer", created.error);
  return created.data as { id: string; name: string };
}

export type NewPattern = {
  id: unknown;
  name: unknown;
  designer: unknown;
  craft: unknown;
  category?: unknown;
  audience?: unknown;
  productUrl?: unknown;
  cover?: { bytes: ArrayBuffer; type: string } | null;
};

export type CreateResult =
  | { ok: true; id: string; /** Something after the save that needs another go. */ warning?: string }
  | { ok: false; error: string; /** The pattern already in the library, when that's the problem. */ existingId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Adds a pattern the owner entered by hand. It only ever makes a library entry: no
 * project, window or purchase record. The id comes from the form, so sending the same
 * form twice makes one pattern. What was typed is manual; blank fields stay blank
 * unless the pasted link is a shop Homegirl can read, as when a link is edited.
 */
export async function createPattern(
  supabase: SupabaseClient,
  ownerId: string,
  input: NewPattern,
  fetcher: PoliteFetcher = new PoliteFetcher(),
): Promise<CreateResult> {
  if (typeof input.id !== "string" || !UUID.test(input.id)) return { ok: false, error: "Reload the page and try again." };
  const values: Record<string, string | null> = {};
  for (const [field, raw] of [
    ["name", input.name],
    ["designer", input.designer],
    ["craft", input.craft],
    ["product_url", input.productUrl],
    ["category", input.category],
    ["audience", input.audience],
  ] as const) {
    const cleaned = cleanFieldValue(field, raw);
    if (!cleaned.ok) return cleaned;
    values[field] = cleaned.value;
  }
  const name = values.name!;
  if (!normalizeKey(name) || !normalizeKey(values.designer)) {
    return { ok: false, error: "Names need at least one letter (A–Z) or number." };
  }
  if (input.cover) {
    const problem = imageProblem(input.cover.bytes, input.cover.type);
    if (problem) return { ok: false, error: problem };
  }

  const craft = values.craft as Craft;
  const designerId = (await findOrCreateDesigner(supabase, ownerId, values.designer!, craft)).id;
  const findExisting = async () => {
    const { data, error } = await supabase
      .from("patterns")
      .select("id")
      .eq("designer_id", designerId)
      .eq("normalized_name", normalizeKey(name))
      .maybeSingle();
    fail("read the library", error);
    return (data as { id: string } | null)?.id ?? null;
  };

  const { error } = await supabase.from("patterns").insert({
    id: input.id,
    owner_id: ownerId,
    designer_id: designerId,
    name,
    craft,
    product_url: values.product_url,
    category: values.category,
    audience: values.audience,
  });
  if ((error as DbError)?.code === "23505") {
    const existingId = await findExisting();
    if (!existingId) return { ok: false, error: "Reload the page and try again." };
    // The same form sent again carries on below; anything else is a pattern already here.
    if (existingId !== input.id) return { ok: false, error: `“${name}” is already in your library.`, existingId };
  } else {
    fail("save the pattern", error);
  }

  const id = input.id;
  for (const field of Object.keys(values)) if (values[field]) await markManual(supabase, ownerId, id, field);
  await saveAlias(supabase, ownerId, id, designerId, name);

  // The pattern is saved. Trouble with its image or link is reported, never undoes it.
  let warning: string | undefined;
  if (input.cover) {
    try {
      const saved = await setManualImage(supabase, ownerId, id, "cover", { kind: "file", ...input.cover });
      if (!saved.ok) warning = saved.error;
    } catch {
      warning = "The image couldn't be saved.";
    }
  }
  if (values.product_url) {
    try {
      await fillFromPage(supabase, fetcher, ownerId, id, values.product_url);
    } catch {
      // Reading the page is a bonus; the link itself is already saved.
    }
  }
  return { ok: true, id, warning };
}

/** Records that the owner set (or cleared) this field by hand. */
export async function markManual(supabase: SupabaseClient, ownerId: string, patternId: string, field: string) {
  const { error } = await supabase.from("field_values").upsert(
    { owner_id: ownerId, pattern_id: patternId, field, origin: "manual", source_id: null, confidence: null, failed_attempts: 0 },
    { onConflict: "pattern_id,field" },
  );
  fail("save where the value came from", error);
}

/** Open suggestions for a field are settled once the owner sets it themselves. */
async function settleOpenItems(supabase: SupabaseClient, patternId: string, field: string) {
  const { error } = await supabase
    .from("review_items")
    .update({ status: "edited", resolved_at: new Date().toISOString() })
    .eq("record_kind", "pattern")
    .eq("record_id", patternId)
    .eq("field", field)
    .eq("status", "open");
  fail("update the review queue", error);
}

export async function saveAlias(supabase: SupabaseClient, ownerId: string, patternId: string, designerId: string, alias: string) {
  const { error } = await supabase
    .from("pattern_aliases")
    .upsert(
      { owner_id: ownerId, pattern_id: patternId, designer_id: designerId, alias },
      { onConflict: "owner_id,designer_id,normalized_alias", ignoreDuplicates: true },
    );
  fail("save the alias", error);
}

function clashMessage(field: string) {
  return field === "pattern_number"
    ? "Another pattern by this designer already has that number."
    : "Another pattern by this designer already has that name.";
}

/** Reads a product page the owner pasted or confirmed, filling only what's still blank. */
async function fillFromPage(
  supabase: SupabaseClient,
  fetcher: PoliteFetcher,
  ownerId: string,
  patternId: string,
  url: string,
): Promise<string> {
  const enricher = enricherForUrl(url);
  if (!enricher) return "Saved. Details aren't read from this site automatically, so add anything else by hand.";
  const result = await enricher.fromUrl(url, fetcher);
  const pattern = await readPattern(supabase, patternId);
  if (!pattern) return "Saved.";
  const outcome = await applyLookup(supabase, fetcher, ownerId, pattern, result);
  if (outcome.kind === "blocked") return "Saved. That site refuses automated requests, so nothing else was filled in.";
  if (outcome.kind !== "match") return "Saved. Couldn't read pattern details from that page.";
  const filled = [
    outcome.fieldsFilled ? `${outcome.fieldsFilled} blank ${outcome.fieldsFilled === 1 ? "field" : "fields"}` : null,
    outcome.cover ? "the cover" : null,
    outcome.lineDrawing ? "the line drawing" : null,
  ].filter(Boolean);
  if (!filled.length) return "Saved. The page had nothing new to add.";
  return `Saved, and filled in ${filled.join(", ").replace(/, ([^,]*)$/, " and $1")} from the page.`;
}

export async function setManualField(
  supabase: SupabaseClient,
  ownerId: string,
  patternId: string,
  field: string,
  raw: unknown,
  fetcher: PoliteFetcher = new PoliteFetcher(),
): Promise<EditResult> {
  const cleaned = cleanFieldValue(field, raw);
  if (!cleaned.ok) return cleaned;
  const value = cleaned.value;
  const pattern = await readPattern(supabase, patternId);
  if (!pattern) return { ok: false, error: "That pattern isn't in the library." };

  let designerId = pattern.designer_id;
  if (field === "designer") designerId = (await findOrCreateDesigner(supabase, ownerId, value!, pattern.craft)).id;
  const changes = field === "designer" ? { designer_id: designerId } : { [field]: value };

  const { error } = await supabase.from("patterns").update(changes).eq("id", patternId);
  if ((error as DbError)?.code === "23505") return { ok: false, error: clashMessage(field) };
  fail(`save the ${fieldSpec(field)!.label.toLowerCase()}`, error);

  await markManual(supabase, ownerId, patternId, field);
  await settleOpenItems(supabase, patternId, field);
  if (field === "name" || field === "designer") {
    await saveAlias(supabase, ownerId, patternId, designerId, field === "name" ? value! : pattern.name);
  }
  if (field === "product_url" && value) return { ok: true, note: await fillFromPage(supabase, fetcher, ownerId, patternId, value) };
  return { ok: true };
}

export type ImageRole = "cover" | "line_drawing";
export type ImageInput = { kind: "file"; bytes: ArrayBuffer; type: string } | { kind: "url"; url: string } | { kind: "none" };

/** Why an image can't be stored, or null when it can. */
function imageProblem(bytes: ArrayBuffer, type: string): string | null {
  if (!IMAGE_TYPES[type.split(";")[0].trim().toLowerCase()]) return "That isn't a JPEG, PNG, WebP or GIF image.";
  if (!bytes.byteLength) return "That image is empty.";
  if (bytes.byteLength > MAX_IMAGE_BYTES) return "That image is over 10 MB.";
  return null;
}

const ROLE_LABEL: Record<ImageRole, string> = { cover: "cover", line_drawing: "line drawing" };

async function removeImages(supabase: SupabaseClient, patternId: string, role: ImageRole, keepId?: string) {
  const { data, error } = await supabase.from("assets").select("id, storage_path").eq("pattern_id", patternId).eq("role", role);
  fail("read images", error);
  const old = ((data ?? []) as { id: string; storage_path: string }[]).filter((a) => a.id !== keepId);
  if (!old.length) return;
  const { error: deleteError } = await supabase.from("assets").delete().in("id", old.map((a) => a.id));
  fail("remove the old image", deleteError);
  const { error: storageError } = await supabase.storage.from(BUCKET).remove(old.map((a) => a.storage_path));
  fail("remove the old image file", storageError);
}

/**
 * Replaces a pattern's cover or line drawing with one the owner uploaded or linked,
 * or removes it. Either way the choice is manual, so enrichment won't add another.
 */
export async function setManualImage(
  supabase: SupabaseClient,
  ownerId: string,
  patternId: string,
  role: ImageRole,
  input: ImageInput,
  fetcher: PoliteFetcher = new PoliteFetcher(),
): Promise<EditResult> {
  if (!(await readPattern(supabase, patternId))) return { ok: false, error: "That pattern isn't in the library." };
  const label = ROLE_LABEL[role];

  if (input.kind === "none") {
    await removeImages(supabase, patternId, role);
    await markManual(supabase, ownerId, patternId, role);
    return { ok: true, note: `Removed the ${label}. It won't be filled in automatically again.` };
  }

  let bytes: ArrayBuffer;
  let type: string;
  let sourceUrl: string | null = null;
  if (input.kind === "url") {
    const cleaned = cleanFieldValue("product_url", input.url);
    if (!cleaned.ok || !cleaned.value) return { ok: false, error: "Paste a full image link, starting with https://" };
    const image = await fetcher.get(cleaned.value, "image/*");
    if (!image.ok) {
      return {
        ok: false,
        error:
          image.reason === "blocked" || image.reason === "robots"
            ? "That site refuses automated requests. Save the image and upload the file instead."
            : "Couldn't fetch an image from that link.",
      };
    }
    bytes = image.body;
    type = image.contentType;
    sourceUrl = cleaned.value;
  } else {
    bytes = input.bytes;
    type = input.type;
  }
  const problem = imageProblem(bytes, type);
  if (problem) return { ok: false, error: problem };
  type = type.split(";")[0].trim().toLowerCase();
  const ext = IMAGE_TYPES[type];

  const hash = createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
  const path = `${ownerId}/${patternId}/${role}-${hash.slice(0, 16)}.${ext}`;
  const upload = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: true });
  fail(`store the ${label}`, upload.error);
  const { data, error } = await supabase
    .from("assets")
    .upsert(
      { owner_id: ownerId, pattern_id: patternId, role, storage_path: path, source_id: null, source_url: sourceUrl, content_hash: hash },
      { onConflict: "pattern_id,role,content_hash" },
    )
    .select("id")
    .single();
  fail(`save the ${label}`, error);
  await removeImages(supabase, patternId, role, (data as { id: string }).id);
  await markManual(supabase, ownerId, patternId, role);
  return { ok: true, note: `Saved the ${label}.` };
}

/**
 * Deletes a pattern with everything that describes it: its details, images, rating and
 * notes. Projects that used it stay whole and only lose the link, and purchase records
 * stay as history.
 */
export async function deletePattern(supabase: SupabaseClient, patternId: string): Promise<EditResult> {
  if (!UUID.test(patternId)) return { ok: false, error: "That pattern isn't in the library." };
  const images = await supabase.from("assets").select("storage_path").eq("pattern_id", patternId);
  fail("read images", images.error);
  const { data, error } = await supabase.from("patterns").delete().eq("id", patternId).select("id");
  fail("delete the pattern", error);
  if (!data?.length) return { ok: false, error: "That pattern isn't in the library." };
  // The pattern is gone; what follows is tidying up, so trouble with it isn't a failed delete.
  const paths = ((images.data ?? []) as { storage_path: string }[]).map((a) => a.storage_path);
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
  await supabase
    .from("review_items")
    .update({ status: "dismissed", resolved_at: new Date().toISOString() })
    .eq("record_kind", "pattern")
    .eq("record_id", patternId)
    .eq("status", "open");
  return { ok: true };
}
