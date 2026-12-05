/**
 * Resolving review items: accept the suggestion, edit it, or dismiss it.
 *
 * - Pattern fields: accepting or editing sets the field by hand (manual wins), exactly
 *   like an edit on the pattern page. Confirming a suggested product link reads the page
 *   and fills what's still blank.
 * - Bundles with unknown contents: the owner lists the patterns inside; each becomes a
 *   library entry (or joins an existing one) with copies from this purchase.
 * - Truncated titles: the owner types the full name; it becomes a library entry the same way.
 * - Dismissing changes nothing but the item. Because items are keyed by their proposed
 *   value, a dismissed suggestion is never asked again.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PoliteFetcher } from "../enrich/http";
import { normalizeKey } from "../keys";
import { cleanFieldValue, parseNameList } from "../library/fields";
import { findOrCreateDesigner, markManual, saveAlias, setManualField, type EditResult } from "../library/edit";
import { formatRuleFor, parsePatternNumber, seedAudience, seedCategory } from "../seed/plan";

export type ReviewAction = "accept" | "edit" | "dismiss";

type Item = {
  id: string;
  record_kind: string;
  record_id: string;
  field: string;
  proposed_value: unknown;
  status: string;
};

type DbError = { message: string } | null;

function fail(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

async function finish(supabase: SupabaseClient, itemId: string, status: "accepted" | "edited" | "dismissed") {
  const { error } = await supabase
    .from("review_items")
    .update({ status, resolved_at: new Date().toISOString() })
    .eq("id", itemId);
  fail("update the review item", error);
}

/** Library entries for patterns that came in one purchase (a bundle, or a cut-off title). */
async function addPurchasedPatterns(
  supabase: SupabaseClient,
  ownerId: string,
  acquisitionId: string,
  names: string[],
  extraAlias: string | null,
): Promise<EditResult> {
  const { data, error } = await supabase
    .from("acquisitions")
    .select("id, source_id, sources(raw)")
    .eq("id", acquisitionId)
    .maybeSingle();
  fail("read the purchase", error);
  const acquisition = data as { id: string; source_id: string; sources: { raw: Record<string, string> | null } | null } | null;
  if (!acquisition) return { ok: false, error: "That purchase isn't in the library." };
  const raw = acquisition.sources?.raw ?? {};
  if (!raw.brand?.trim()) return { ok: false, error: "This purchase has no designer on record, so it can't be added yet." };

  const designer = await findOrCreateDesigner(supabase, ownerId, raw.brand.trim(), "sewing");
  const formats = formatRuleFor(raw.format ?? "")?.formats ?? [];
  const category = seedCategory(raw.category ?? "");

  const existing = await supabase
    .from("patterns")
    .select("id, normalized_name, pattern_number")
    .eq("designer_id", designer.id);
  fail("read patterns", existing.error);
  const aliases = await supabase.from("pattern_aliases").select("pattern_id, normalized_alias").eq("designer_id", designer.id);
  fail("read pattern aliases", aliases.error);
  const rows = (existing.data ?? []) as { id: string; normalized_name: string; pattern_number: string | null }[];
  const aliasRows = (aliases.data ?? []) as { pattern_id: string; normalized_alias: string }[];

  let created = 0;
  for (const name of names) {
    const key = normalizeKey(name);
    const number = parsePatternNumber(name);
    let patternId =
      (number && rows.find((r) => r.pattern_number?.toLowerCase() === number.toLowerCase())?.id) ||
      aliasRows.find((a) => a.normalized_alias === key)?.pattern_id ||
      rows.find((r) => r.normalized_name === key)?.id;

    if (!patternId) {
      const audience = seedAudience(raw.category ?? "", name);
      const inserted = await supabase
        .from("patterns")
        .insert({ owner_id: ownerId, designer_id: designer.id, craft: "sewing", name, pattern_number: number, category, audience })
        .select("id")
        .single();
      fail(`save ${name}`, inserted.error);
      patternId = (inserted.data as { id: string }).id;
      rows.push({ id: patternId, normalized_name: key ?? "", pattern_number: number });
      created += 1;

      // The owner typed the name; everything else comes from the purchase record.
      await markManual(supabase, ownerId, patternId, "name");
      const sourced = { designer: true, craft: true, pattern_number: number, category, audience };
      const fields = Object.entries(sourced).filter(([, v]) => v).map(([field]) => field);
      const { error: fvError } = await supabase.from("field_values").upsert(
        fields.map((field) => ({
          owner_id: ownerId,
          pattern_id: patternId,
          field,
          origin: "source",
          source_id: acquisition.source_id,
          confidence: null,
        })),
        { onConflict: "pattern_id,field" },
      );
      fail("save where the values came from", fvError);
    }

    await saveAlias(supabase, ownerId, patternId, designer.id, name);
    if (extraAlias) await saveAlias(supabase, ownerId, patternId, designer.id, extraAlias);
    if (formats.length) {
      const { error: copyError } = await supabase.from("copies").upsert(
        formats.map((format) => ({ owner_id: ownerId, pattern_id: patternId, acquisition_id: acquisition.id, format })),
        { onConflict: "pattern_id,acquisition_id,format", ignoreDuplicates: true },
      );
      fail("save copies", copyError);
    }
  }

  const { error: statusError } = await supabase.from("acquisitions").update({ contents_status: "resolved" }).eq("id", acquisition.id);
  fail("update the purchase", statusError);
  const linked = names.length - created;
  const parts = [
    created ? `added ${created} ${created === 1 ? "pattern" : "patterns"}` : null,
    linked ? `linked ${linked} already in the library` : null,
  ].filter(Boolean);
  return { ok: true, note: `Done: ${parts.join(", ")}.` };
}

export async function resolveReviewItem(
  supabase: SupabaseClient,
  ownerId: string,
  itemId: string,
  action: ReviewAction,
  value?: unknown,
  fetcher?: PoliteFetcher,
): Promise<EditResult> {
  const { data, error } = await supabase
    .from("review_items")
    .select("id, record_kind, record_id, field, proposed_value, status")
    .eq("id", itemId)
    .maybeSingle();
  fail("read the review item", error);
  const item = data as Item | null;
  if (!item) return { ok: false, error: "That review item doesn't exist." };
  if (item.status !== "open") return { ok: false, error: "That item was already resolved." };

  if (action === "dismiss") {
    await finish(supabase, item.id, "dismissed");
    return { ok: true };
  }

  let result: EditResult;
  if (item.record_kind === "pattern") {
    const input = action === "accept" ? item.proposed_value : value;
    if (action === "accept" && input == null) return { ok: false, error: "There's no suggestion to accept. Edit it instead." };
    result = await setManualField(supabase, ownerId, item.record_id, item.field, input == null ? "" : String(input), fetcher);
  } else if (item.record_kind === "acquisition" && (item.field === "contents" || item.field === "title_as_bought")) {
    if (action === "accept") return { ok: false, error: "There's no suggestion to accept. Type the names instead." };
    let names: string[];
    let extraAlias: string | null = null;
    if (item.field === "contents") {
      names = parseNameList(value);
      if (!names.length) return { ok: false, error: "Type the patterns in the bundle, one per line." };
    } else {
      const cleaned = cleanFieldValue("name", value);
      if (!cleaned.ok) return { ok: false, error: "Type the full pattern name." };
      names = [cleaned.value!];
      const title = await supabase.from("acquisitions").select("title_as_bought").eq("id", item.record_id).maybeSingle();
      fail("read the purchase", title.error);
      extraAlias = (title.data as { title_as_bought: string } | null)?.title_as_bought ?? null;
    }
    result = await addPurchasedPatterns(supabase, ownerId, item.record_id, names, extraAlias);
  } else {
    return { ok: false, error: "This kind of item can't be resolved here yet." };
  }

  if (!result.ok) return result;
  await finish(supabase, item.id, action === "accept" ? "accepted" : "edited");
  return result;
}
