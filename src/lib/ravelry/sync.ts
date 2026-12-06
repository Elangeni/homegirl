/**
 * The daily Ravelry library sync. Lists every item in the owner's Ravelry library (a
 * few cheap requests), skips the ones already kept as sources, and files the rest in
 * small batches until the time budget runs out. The next run carries on where this one
 * stopped, so the first full sync of a large library simply takes a few nights (or a
 * few presses of the button on Sources). Nothing is ever deleted: an item removed from
 * Ravelry stays in the library.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { storeImage, type FieldValue } from "../enrich/apply";
import type { PoliteFetcher } from "../enrich/http";
import { writeSeedImport } from "../seed/write";
import { LIBRARY_TYPES, type LibraryType, type RavelryClient } from "./client";
import { coverPhotoUrl, patternPageUrl, ravelryPlan, volumeExternalId, type LibraryItem } from "./plan";
import type { RavelryPattern, Volume } from "./types";

export type RavelrySyncSummary = {
  /** Items in the Ravelry library right now. */
  libraryItems: number;
  /** Items filed by this run. */
  processed: number;
  /** Items still to file; the next run continues. */
  remaining: number;
  newPatterns: number;
  updatedPatterns: number;
  covers: number;
  /** Items whose patterns are all outside the library's crafts (weaving, say). */
  skipped: number;
};

export type SyncOptions = {
  client: RavelryClient;
  /** Fetches cover photos; null skips covers. */
  imageFetcher: PoliteFetcher | null;
  budgetMs: number;
  batchSize?: number;
};

function fail(what: string, error: { message: string } | null) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

async function knownVolumes(supabase: SupabaseClient, ownerId: string): Promise<Set<string>> {
  const known = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("sources")
      .select("external_id")
      .eq("owner_id", ownerId)
      .eq("kind", "ravelry")
      .order("external_id")
      .range(from, from + 999);
    fail("read Ravelry sources", error);
    for (const r of data ?? []) known.add(r.external_id as string);
    if (!data || data.length < 1000) return known;
  }
}

export async function syncRavelry(
  supabase: SupabaseClient,
  ownerId: string,
  { client, imageFetcher, budgetMs, batchSize = 10 }: SyncOptions,
): Promise<RavelrySyncSummary> {
  const started = Date.now();
  const summary: RavelrySyncSummary = {
    libraryItems: 0,
    processed: 0,
    remaining: 0,
    newPatterns: 0,
    updatedPatterns: 0,
    covers: 0,
    skipped: 0,
  };

  // 1. The whole library, one type at a time; an item listed under two types counts once.
  const library = new Map<number, { volume: Volume; type: LibraryType }>();
  for (const type of LIBRARY_TYPES) {
    for (const volume of await client.libraryVolumes(type)) {
      if (!library.has(volume.id)) library.set(volume.id, { volume, type });
    }
  }
  summary.libraryItems = library.size;

  // 2. Only items not filed yet.
  const known = await knownVolumes(supabase, ownerId);
  const pending = [...library.values()].filter(({ volume }) => !known.has(volumeExternalId(volume.id)));
  summary.remaining = pending.length;

  // 3. File them in small batches while time remains.
  for (let i = 0; i < pending.length; i += batchSize) {
    if (Date.now() - started > budgetMs) break;
    const batch = pending.slice(i, i + batchSize);

    const idsByVolume = new Map<number, number[]>();
    for (const { volume } of batch) {
      const ids =
        volume.pattern_id != null
          ? [volume.pattern_id]
          : volume.pattern_source_id != null
            ? await client.sourcePatternIds(volume.pattern_source_id)
            : [];
      idsByVolume.set(volume.id, ids);
    }
    const found = await client.patterns([...new Set([...idsByVolume.values()].flat())]);
    const items: LibraryItem[] = batch.map(({ volume, type }) => ({
      volume,
      type,
      patterns: (idsByVolume.get(volume.id) ?? []).map((id) => found.get(id)).filter((p): p is RavelryPattern => Boolean(p)),
    }));

    const plan = ravelryPlan(items);
    const written = await writeSeedImport(supabase, ownerId, plan, { sourceKind: "ravelry" });
    summary.newPatterns += written.newPatterns;
    summary.updatedPatterns += written.updatedPatterns;
    summary.skipped += plan.skipped;
    summary.covers += await linkFilesAndCovers(supabase, ownerId, items, imageFetcher);
    summary.processed += batch.length;
    summary.remaining -= batch.length;
  }
  return summary;
}

/**
 * For each pattern filed: a link to the PDF's place in the Ravelry library (never a copy)
 * and the pattern page's lead photo as the cover, unless it already has one or the owner
 * chose or removed it by hand. Returns the number of covers stored.
 */
async function linkFilesAndCovers(
  supabase: SupabaseClient,
  ownerId: string,
  items: LibraryItem[],
  imageFetcher: PoliteFetcher | null,
): Promise<number> {
  const ravelryIds = [...new Set(items.flatMap((i) => i.patterns.map((p) => p.id)))];
  if (!ravelryIds.length) return 0;
  const [patterns, sources] = await Promise.all([
    supabase.from("patterns").select("id, ravelry_pattern_id").eq("owner_id", ownerId).in("ravelry_pattern_id", ravelryIds),
    supabase
      .from("sources")
      .select("id, external_id")
      .eq("owner_id", ownerId)
      .eq("kind", "ravelry")
      .in(
        "external_id",
        items.map((i) => volumeExternalId(i.volume.id)),
      ),
  ]);
  fail("read Ravelry patterns", patterns.error);
  fail("read Ravelry sources", sources.error);
  const patternId = new Map((patterns.data ?? []).map((p) => [Number(p.ravelry_pattern_id), p.id as string]));
  const sourceId = new Map((sources.data ?? []).map((s) => [s.external_id as string, s.id as string]));

  const resources = items.flatMap(({ volume, type, patterns: ps }) =>
    type === "pdf" || volume.has_downloads
      ? ps.flatMap((p) => {
          const id = patternId.get(p.id);
          const location = patternPageUrl(p);
          return id && location
            ? [
                {
                  owner_id: ownerId,
                  pattern_id: id,
                  kind: "pattern_pdf",
                  title: "PDF in your Ravelry library",
                  location,
                  resource_key: `ravelry-volume:${volume.id}`,
                  source_id: sourceId.get(volumeExternalId(volume.id)) ?? null,
                },
              ]
            : [];
        })
      : [],
  );
  if (resources.length) {
    const { error } = await supabase
      .from("resources")
      .upsert(resources, { onConflict: "pattern_id,kind,resource_key", ignoreDuplicates: true });
    fail("save Ravelry library links", error);
  }

  if (!imageFetcher) return 0;
  let covers = 0;
  const done = new Set<number>();
  for (const { volume, patterns: ps } of items) {
    for (const p of ps) {
      const id = patternId.get(p.id);
      const url = coverPhotoUrl(p);
      const source = sourceId.get(volumeExternalId(volume.id));
      if (!id || !url || !source || done.has(p.id)) continue;
      done.add(p.id);
      const { data, error } = await supabase
        .from("field_values")
        .select("field, origin, source_id, failed_attempts")
        .eq("owner_id", ownerId)
        .eq("pattern_id", id);
      fail("read field provenance", error);
      const fvs = new Map((data as FieldValue[] | null)?.map((f) => [f.field, f]) ?? []);
      if ((await storeImage(supabase, imageFetcher, ownerId, id, "cover", url, source, fvs)) === "stored") covers++;
    }
  }
  return covers;
}
