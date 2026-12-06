/**
 * Seed catalog import, writing half: applies an ImportPlan with keyed upserts.
 *
 * - Every insert lands on a unique key and does nothing if the row exists, so
 *   running the same file twice changes nothing.
 * - Patterns are matched before anything is created: designer + pattern number,
 *   then any title the pattern was bought under (aliases), then designer + name.
 * - On an existing pattern, the import only writes fields that are blank with no
 *   provenance or that a seed row supplied earlier. Manual values and values
 *   from other sources (enrichment) are never touched.
 *
 * Runs with the signed-in owner's client (row-level security applies) or the job client;
 * every read is scoped to ownerId either way.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeKey } from "../keys";
import type { ImportPlan, PatternField, PlannedPattern } from "./plan";

export type ImportSummary = {
  rows: number;
  newPatterns: number;
  updatedPatterns: number;
  newDesigners: number;
  newAcquisitions: number;
  newCopies: number;
  newReviewItems: number;
};

type Row = Record<string, unknown>;
const CHUNK = 50;

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function check<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`Couldn't ${what}: ${result.error.message}`);
  return result.data as T;
}

export function proposedHash(value: unknown) {
  return createHash("sha256")
    .update(JSON.stringify(value ?? null))
    .digest("hex");
}

export type WriteOptions = {
  /** What kind of source the plan's sources are: seed CSV rows or emails. */
  sourceKind?: "seed_csv_row" | "email" | "ravelry";
};

/** Pattern columns the source can supply, by provenance field name. */
function patternColumns(p: PlannedPattern, craft: string): Partial<Record<PatternField, string | null>> {
  return {
    name: p.name,
    craft,
    pattern_number: p.patternNumber,
    category: p.category,
    audience: p.audience,
    size_range: p.sizeRange,
    description: p.details?.description ?? null,
    product_url: p.details?.product_url ?? null,
    yarn_weight: p.details?.yarn_weight ?? null,
    yardage: p.details?.yardage ?? null,
    needle_sizes: p.details?.needle_sizes ?? null,
    hook_sizes: p.details?.hook_sizes ?? null,
    gauge: p.details?.gauge ?? null,
  };
}

export async function writeSeedImport(
  supabase: SupabaseClient,
  ownerId: string,
  plan: ImportPlan,
  { sourceKind = "seed_csv_row" }: WriteOptions = {},
): Promise<ImportSummary> {
  if (plan.problems.length) throw new Error("This plan has problems and can't be imported.");
  const summary: ImportSummary = {
    rows: plan.sources.length,
    newPatterns: 0,
    updatedPatterns: 0,
    newDesigners: 0,
    newAcquisitions: 0,
    newCopies: 0,
    newReviewItems: 0,
  };
  const now = new Date().toISOString();

  // 1. Sources: one per seed row, keyed by file hash + row number.
  for (const batch of chunks(plan.sources)) {
    check(
      await supabase.from("sources").upsert(
        batch.map((s) => ({
          owner_id: ownerId,
          kind: sourceKind,
          external_id: s.externalId,
          reference: s.reference,
          notes: s.notes,
          raw: s.raw,
          fetched_at: now,
        })),
        { onConflict: "owner_id,kind,external_id", ignoreDuplicates: true },
      ),
      "save the seed rows",
    );
  }
  const seedSources = check<{ id: string; external_id: string }[]>(
    await supabase.from("sources").select("id, external_id").eq("owner_id", ownerId).eq("kind", sourceKind),
    "read the sources",
  );
  const seedSourceIds = new Set(seedSources.map((s) => s.id));
  const sourceId = new Map(seedSources.map((s) => [s.external_id, s.id]));

  // 2. Designers: matched on normalized name or any alias.
  const designerId = new Map<string, string>();
  const designerCrafts = new Map<string, string[]>();
  const loadDesigners = async () => {
    const rows = check<
      {
        id: string;
        normalized_name: string;
        aliases: string[];
        crafts: string[] | null;
      }[]
    >(
      await supabase.from("designers").select("id, normalized_name, aliases, crafts").eq("owner_id", ownerId),
      "read designers",
    );
    for (const d of rows) {
      designerId.set(d.normalized_name, d.id);
      designerCrafts.set(d.id, d.crafts ?? []);
      for (const alias of d.aliases) {
        const key = normalizeKey(alias);
        if (key && !designerId.has(key)) designerId.set(key, d.id);
      }
    }
  };
  await loadDesigners();
  const newDesigners = plan.designers.filter((d) => !designerId.has(d.key));
  if (newDesigners.length) {
    const inserted = check<Row[]>(
      await supabase
        .from("designers")
        .upsert(
          newDesigners.map((d) => {
            const stated = [
              ...new Set(plan.patterns.filter((p) => p.designerKey === d.key && p.craft).map((p) => p.craft!)),
            ];
            return {
              owner_id: ownerId,
              name: d.name,
              aliases: [d.name],
              crafts: stated.length ? stated : ["sewing"],
            };
          }),
          { onConflict: "owner_id,normalized_name", ignoreDuplicates: true },
        )
        .select("id"),
      "save designers",
    );
    summary.newDesigners = inserted.length;
    await loadDesigners();
  }

  // 3. Patterns: match existing ones first, then create the rest.
  const existing = check<Row[]>(
    await supabase
      .from("patterns")
      .select(
        "id, designer_id, normalized_name, pattern_number, ravelry_pattern_id, name, craft, category, audience, size_range, description, product_url, yarn_weight, yardage, needle_sizes, hook_sizes, gauge",
      )
      .eq("owner_id", ownerId),
    "read patterns",
  );
  const aliases = check<{ pattern_id: string; designer_id: string; normalized_alias: string }[]>(
    await supabase.from("pattern_aliases").select("pattern_id, designer_id, normalized_alias").eq("owner_id", ownerId),
    "read pattern aliases",
  );
  const byNumber = new Map<string, Row>();
  const byName = new Map<string, Row>();
  const byId = new Map<string, Row>();
  const byRavelry = new Map<number, Row>();
  for (const p of existing) {
    byId.set(p.id as string, p);
    if (p.ravelry_pattern_id != null) byRavelry.set(Number(p.ravelry_pattern_id), p);
    byName.set(`${p.designer_id}:${p.normalized_name}`, p);
    if (p.pattern_number) byNumber.set(`${p.designer_id}#${String(p.pattern_number).toLowerCase()}`, p);
  }
  for (const a of aliases) {
    const p = byId.get(a.pattern_id);
    if (p) byName.set(`${a.designer_id}:${a.normalized_alias}`, p);
  }

  // Craft: stated by the source, else the designer's only craft, else sewing (the library's default).
  const craftFor = (p: PlannedPattern, dId: string) => {
    if (p.craft) return p.craft;
    const crafts = designerCrafts.get(dId) ?? [];
    return crafts.length === 1 ? crafts[0] : "sewing";
  };

  const patternId = new Map<string, string>(); // plan key → id
  const toInsert: { plan: PlannedPattern; row: Row }[] = [];
  const matched: { plan: PlannedPattern; row: Row }[] = [];
  for (const p of plan.patterns) {
    const dId = designerId.get(p.designerKey);
    if (!dId) throw new Error(`Designer missing for ${p.name}.`);
    const hit =
      (p.ravelryPatternId != null && byRavelry.get(p.ravelryPatternId)) ||
      (p.patternNumber && byNumber.get(`${dId}#${p.patternNumber.toLowerCase()}`)) ||
      p.aliases.map((a) => byName.get(`${dId}:${normalizeKey(a)}`)).find(Boolean) ||
      byName.get(`${dId}:${normalizeKey(p.name)}`);
    if (hit) {
      matched.push({ plan: p, row: hit });
      patternId.set(p.key, hit.id as string);
    } else {
      toInsert.push({
        plan: p,
        row: {
          owner_id: ownerId,
          designer_id: dId,
          ravelry_pattern_id: p.ravelryPatternId ?? null,
          ...patternColumns(p, craftFor(p, dId)),
        },
      });
    }
  }

  const fieldValues: Row[] = [];
  const provenance = (id: string, p: PlannedPattern, fields: PatternField[]) => {
    for (const field of fields) {
      const source = p.fieldSources[field];
      if (!source) continue;
      fieldValues.push({
        owner_id: ownerId,
        pattern_id: id,
        field,
        origin: "source",
        source_id: sourceId.get(source),
        confidence: null,
      });
    }
  };

  for (const batch of chunks(toInsert)) {
    const inserted = check<{ id: string; designer_id: string; normalized_name: string }[]>(
      await supabase
        .from("patterns")
        .upsert(
          batch.map((b) => b.row),
          {
            onConflict: "owner_id,designer_id,normalized_name",
            ignoreDuplicates: true,
          },
        )
        .select("id, designer_id, normalized_name"),
      "save patterns",
    );
    summary.newPatterns += inserted.length;
    const insertedByKey = new Map(inserted.map((r) => [`${r.designer_id}:${r.normalized_name}`, r.id]));
    for (const { plan: p, row } of batch) {
      const id = insertedByKey.get(`${row.designer_id}:${normalizeKey(p.name)}`);
      if (!id) throw new Error(`Couldn't save ${p.name}; it may clash with an existing pattern.`);
      patternId.set(p.key, id);
      provenance(id, p, Object.keys(p.fieldSources) as PatternField[]);
    }
  }

  // Existing patterns: refresh only fields that are blank-without-provenance or seed-owned.
  if (matched.length) {
    const ids = matched.map((m) => m.row.id as string);
    const fv: {
      pattern_id: string;
      field: string;
      origin: string;
      source_id: string | null;
    }[] = [];
    for (const batch of chunks(ids)) {
      fv.push(
        ...check<typeof fv>(
          await supabase
            .from("field_values")
            .select("pattern_id, field, origin, source_id")
            .eq("owner_id", ownerId)
            .in("pattern_id", batch),
          "read field provenance",
        ),
      );
    }
    const fvByKey = new Map(fv.map((f) => [`${f.pattern_id}:${f.field}`, f]));
    for (const { plan: p, row } of matched) {
      const id = row.id as string;
      const changes: Row = {};
      const changedFields: PatternField[] = [];
      // A pattern first seen elsewhere gains its Ravelry ID, so the next sync matches on it.
      if (p.ravelryPatternId != null && row.ravelry_pattern_id == null) changes.ravelry_pattern_id = p.ravelryPatternId;
      for (const [field, value] of Object.entries(patternColumns(p, craftFor(p, row.designer_id as string))) as [
        PatternField,
        string | null,
      ][]) {
        if (field === "craft" && !p.fieldSources.craft) continue; // only a stated craft replaces one
        if (value == null || row[field] === value) continue;
        const prior = fvByKey.get(`${id}:${field}`);
        const seedOwned = prior?.origin === "source" && prior.source_id != null && seedSourceIds.has(prior.source_id);
        if (prior && !seedOwned) continue; // manual, inferred or another source: leave it
        changes[field] = value;
        changedFields.push(field);
      }
      if (Object.keys(changes).length) {
        check(await supabase.from("patterns").update(changes).eq("id", id).eq("owner_id", ownerId), `update ${p.name}`);
        if (changedFields.length) summary.updatedPatterns += 1;
        provenance(id, p, changedFields);
      }
    }
  }

  for (const batch of chunks(fieldValues)) {
    check(
      await supabase.from("field_values").upsert(batch, { onConflict: "pattern_id,field" }),
      "save field provenance",
    );
  }

  // Every title a pattern was bought under becomes an alias key for later matching.
  const aliasRows = plan.patterns.flatMap((p) =>
    p.aliases.map((alias) => ({
      owner_id: ownerId,
      pattern_id: patternId.get(p.key),
      designer_id: designerId.get(p.designerKey),
      alias,
    })),
  );
  for (const batch of chunks(aliasRows)) {
    check(
      await supabase.from("pattern_aliases").upsert(batch, {
        onConflict: "owner_id,designer_id,normalized_alias",
        ignoreDuplicates: true,
      }),
      "save pattern aliases",
    );
  }

  // 4. Acquisitions: one per seed row or receipt line, keyed by source + line item.
  // The same order can reach us twice through different sources (a re-forwarded
  // receipt, Takeout); a line already held under its seller + order number is reused.
  const orderLine = (seller: string, order: string, line: string) => `${normalizeKey(seller)}|${order}|${line}`;
  const heldOrderLines = new Map<string, string>();
  const orderNumbers = [
    ...new Set(plan.acquisitions.flatMap((a) => (a.seller && a.orderNumber ? [a.orderNumber] : []))),
  ];
  for (const batch of chunks(orderNumbers)) {
    const rows = check<
      {
        id: string;
        seller: string;
        order_number: string;
        line_item_key: string;
      }[]
    >(
      await supabase
        .from("acquisitions")
        .select("id, seller, order_number, line_item_key")
        .eq("owner_id", ownerId)
        .in("order_number", batch)
        .not("seller", "is", null),
      "read orders",
    );
    for (const r of rows) heldOrderLines.set(orderLine(r.seller, r.order_number, r.line_item_key), r.id);
  }
  type AcqRef = {
    sourceExternalId: string;
    lineItemKey: string;
    seller?: string | null;
    orderNumber?: string | null;
  };
  const heldElsewhere = (a: AcqRef) =>
    a.seller && a.orderNumber ? heldOrderLines.get(orderLine(a.seller, a.orderNumber, a.lineItemKey)) : undefined;
  for (const batch of chunks(plan.acquisitions.filter((a) => !heldElsewhere(a)))) {
    const inserted = check<Row[]>(
      await supabase
        .from("acquisitions")
        .upsert(
          batch.map((a) => ({
            owner_id: ownerId,
            source_id: sourceId.get(a.sourceExternalId),
            line_item_key: a.lineItemKey,
            title_as_bought: a.titleAsBought,
            release_type: a.releaseType,
            acquired_on: a.acquiredOn,
            method: a.method,
            collection: a.collection,
            price: a.price,
            seller: a.seller ?? null,
            order_number: a.orderNumber ?? null,
            currency: a.currency ?? null,
            contents_status: a.contentsStatus,
          })),
          {
            onConflict: "owner_id,source_id,line_item_key",
            ignoreDuplicates: true,
          },
        )
        .select("id"),
      "save acquisitions",
    );
    summary.newAcquisitions += inserted.length;
  }
  const acquisitionId = new Map<string, string>();
  for (const batch of chunks([...sourceId.values()])) {
    const rows = check<{ id: string; source_id: string; line_item_key: string }[]>(
      await supabase
        .from("acquisitions")
        .select("id, source_id, line_item_key")
        .eq("owner_id", ownerId)
        .in("source_id", batch),
      "read acquisitions",
    );
    for (const r of rows) acquisitionId.set(`${r.source_id}|${r.line_item_key}`, r.id);
  }
  const acqId = (a: AcqRef) =>
    acquisitionId.get(`${sourceId.get(a.sourceExternalId)}|${a.lineItemKey}`) ?? heldElsewhere(a);

  // 5. Copies: each format of a pattern, tied to the acquisition that gave it.
  const copyRows = plan.acquisitions.flatMap((a) =>
    a.patternKey
      ? a.formats.map((format) => ({
          owner_id: ownerId,
          pattern_id: patternId.get(a.patternKey!),
          acquisition_id: acqId(a),
          format,
        }))
      : [],
  );
  for (const batch of chunks(copyRows)) {
    const inserted = check<Row[]>(
      await supabase
        .from("copies")
        .upsert(batch, {
          onConflict: "pattern_id,acquisition_id,format",
          ignoreDuplicates: true,
        })
        .select("id"),
      "save copies",
    );
    summary.newCopies += inserted.length;
  }

  const acqRefFor = (t: AcqRef) =>
    acqId(
      plan.acquisitions.find((a) => a.sourceExternalId === t.sourceExternalId && a.lineItemKey === t.lineItemKey) ?? t,
    );

  // 6. Review items: keyed by record + field + proposed value, so a re-run never asks twice.
  const reviewRows = plan.reviews.map((r) => ({
    owner_id: ownerId,
    record_kind: r.target.kind,
    record_id: r.target.kind === "pattern" ? patternId.get(r.target.patternKey) : acqRefFor(r.target),
    field: r.field,
    proposed_value: r.proposedValue,
    proposed_hash: proposedHash(r.proposedValue),
    reason: r.reason,
    source_id: sourceId.get(r.sourceExternalId),
  }));
  for (const batch of chunks(reviewRows)) {
    const inserted = check<Row[]>(
      await supabase
        .from("review_items")
        .upsert(batch, {
          onConflict: "owner_id,record_kind,record_id,field,proposed_hash",
          ignoreDuplicates: true,
        })
        .select("id"),
      "save review items",
    );
    summary.newReviewItems += inserted.length;
  }

  return summary;
}
