/**
 * Turns Ravelry library items into the same ImportPlan the seed import and live intake
 * use, so matching, keyed upserts and manual-wins come from one writer (seed/write.ts).
 *
 * - One library item (volume) = one source, keyed "volume:<id>".
 * - A single-pattern item gives one acquisition; a book, magazine or booklet gives one
 *   acquisition per pattern in it, with the item's title as the collection.
 * - Patterns are keyed by Ravelry pattern ID. Only values Ravelry states are used:
 *   no price (the library doesn't give one), no audience, no guessed formats.
 */
import { normalizeKey } from "../keys";
import type { DetailField, ImportPlan, PatternField, PlannedAcquisition, PlannedPattern } from "../seed/plan";
import type { LibraryType } from "./client";
import type { NeedleSize, RavelryPattern, Volume } from "./types";

export type LibraryItem = { volume: Volume; type: LibraryType; patterns: RavelryPattern[] };

export const volumeExternalId = (volumeId: number) => `volume:${volumeId}`;
export const patternPageUrl = (p: Pick<RavelryPattern, "permalink">) =>
  p.permalink ? `https://www.ravelry.com/patterns/library/${encodeURIComponent(p.permalink)}` : null;

type Craft = "knitting" | "crochet";

/** Ravelry's craft as a library craft. Weaving and other crafts aren't part of the library. */
export function craftOf(p: RavelryPattern): Craft | null {
  const name = normalizeKey(p.craft?.name ?? p.craft?.permalink ?? "") ?? "";
  if (name.includes("crochet")) return "crochet";
  if (name.includes("knitting")) return "knitting"; // also machine and loom knitting
  return null;
}

/** "2024/01/05 12:00:00 -0500" or "2024-01-05…" → "2024-01-05". */
export function ravelryDate(value: string | null | undefined): string | null {
  const m = value?.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const clean = (s: string | null | undefined) => {
  const t = s?.replace(/\r\n/g, "\n").trim();
  return t ? t : null;
};

function yardage(p: RavelryPattern): string | null {
  if (p.yardage && p.yardage_max && p.yardage_max !== p.yardage) return `${p.yardage}–${p.yardage_max} yards`;
  if (p.yardage) return `${p.yardage} yards`;
  return clean(p.yardage_description);
}

/** Needle and hook sizes, split the way Ravelry marks them. */
export function toolSizes(p: RavelryPattern, craft: Craft): { needles: string | null; hooks: string | null } {
  const raw = p.pattern_needle_sizes;
  if (!raw) return { needles: null, hooks: null };
  if (typeof raw === "string") {
    const value = clean(raw);
    return craft === "crochet" ? { needles: null, hooks: value } : { needles: value, hooks: null };
  }
  const names = (list: NeedleSize[]) => {
    const unique = [...new Set(list.map((n) => clean(n.name)).filter((n): n is string => Boolean(n)))];
    return unique.length ? unique.join(", ") : null;
  };
  const isHook = (n: NeedleSize) => Boolean(n.crochet) || (Boolean(n.hook) && !n.knitting);
  return { needles: names(raw.filter((n) => !isHook(n))), hooks: names(raw.filter(isHook)) };
}

/** The pattern page's lead photo, the one Ravelry shows first. */
export function coverPhotoUrl(p: RavelryPattern): string | null {
  const photos = [...(p.photos ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const designers = new Set((p.pattern_author?.users ?? []).map((u) => u.id).filter((id) => id != null));
  // Prefer a photo the designer uploaded, when Ravelry says who that is.
  const lead = (designers.size ? photos.find((ph) => ph.user_id != null && designers.has(ph.user_id)) : undefined) ?? photos[0];
  return lead?.medium2_url ?? lead?.medium_url ?? lead?.small2_url ?? null;
}

export function details(p: RavelryPattern, craft: Craft): Partial<Record<DetailField, string>> {
  const tools = toolSizes(p, craft);
  const out: Partial<Record<DetailField, string | null>> = {
    description: clean(p.notes),
    product_url: patternPageUrl(p),
    yarn_weight: clean(p.yarn_weight?.name) ?? clean(p.yarn_weight_description),
    yardage: yardage(p),
    gauge: clean(p.gauge_description),
    needle_sizes: tools.needles,
    hook_sizes: tools.hooks,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as Partial<Record<DetailField, string>>;
}

export type RavelryPlan = ImportPlan & {
  /** Library items whose patterns are all outside the library's crafts; kept as sources only. */
  skipped: number;
};

export function ravelryPlan(items: LibraryItem[]): RavelryPlan {
  const plan: RavelryPlan = {
    fileHash: "ravelry",
    sources: [],
    designers: [],
    patterns: [],
    acquisitions: [],
    reviews: [],
    problems: [],
    skipped: 0,
  };
  const designers = new Map<string, string>();
  const patterns = new Map<string, PlannedPattern>();

  for (const { volume, type, patterns: found } of items) {
    const externalId = volumeExternalId(volume.id);
    const single = volume.pattern_id != null;
    plan.sources.push({
      externalId,
      rowNumber: 0,
      reference: single && found[0] ? patternPageUrl(found[0]) : null,
      notes: null,
      raw: {
        volume_id: String(volume.id),
        type,
        title: volume.title ?? "",
        ...(volume.pattern_id != null ? { pattern_id: String(volume.pattern_id) } : {}),
        ...(volume.pattern_source_id != null ? { pattern_source_id: String(volume.pattern_source_id) } : {}),
      },
    });

    const pdf = type === "pdf" || Boolean(volume.has_downloads);
    const acquiredOn = ravelryDate(volume.created_at);
    let kept = 0;

    for (const p of found) {
      const craft = craftOf(p);
      const name = clean(p.name);
      const designer = clean(p.pattern_author?.name);
      const designerKey = normalizeKey(designer ?? "");
      if (!craft || !name || !designer || !designerKey) continue;
      kept++;
      if (!designers.has(designerKey)) designers.set(designerKey, designer);

      const key = `ravelry:${p.id}`;
      let pattern = patterns.get(key);
      if (!pattern) {
        const category = clean(p.pattern_categories?.[0]?.name);
        const sizeRange = clean(p.sizes_available);
        const extra = details(p, craft);
        pattern = {
          key,
          designerKey,
          name,
          patternNumber: null,
          category,
          audience: null,
          sizeRange,
          craft,
          ravelryPatternId: p.id,
          details: extra,
          aliases: [name],
          fieldSources: {},
        };
        const stated: PatternField[] = ["name", "craft", "designer"];
        if (category) stated.push("category");
        if (sizeRange) stated.push("size_range");
        stated.push(...(Object.keys(extra) as DetailField[]));
        for (const field of stated) pattern.fieldSources[field] = externalId;
        patterns.set(key, pattern);
        plan.patterns.push(pattern);
      }

      const acquisition: PlannedAcquisition = {
        sourceExternalId: externalId,
        lineItemKey: `pattern:${p.id}`,
        titleAsBought: single ? (clean(volume.title) ?? name) : name,
        releaseType: single ? "single" : "bundle",
        acquiredOn,
        method: p.free ? "free" : "purchase",
        collection: single ? null : clean(volume.title),
        price: p.free ? 0 : null,
        contentsStatus: "resolved",
        patternKey: key,
        formats: pdf ? ["pdf"] : [],
      };
      plan.acquisitions.push(acquisition);
    }

    // A book or magazine whose patterns Ravelry doesn't list: keep it, flagged.
    if (!found.length && !single) {
      const lineItemKey = "contents";
      plan.acquisitions.push({
        sourceExternalId: externalId,
        lineItemKey,
        titleAsBought: clean(volume.title) ?? `Ravelry library item ${volume.id}`,
        releaseType: "bundle",
        acquiredOn,
        method: "purchase",
        collection: clean(volume.title),
        price: null,
        contentsStatus: "unidentified",
        patternKey: null,
        formats: [],
      });
      plan.reviews.push({
        target: { kind: "acquisition", sourceExternalId: externalId, lineItemKey },
        field: "contents",
        proposedValue: null,
        reason: "Ravelry doesn't list the patterns in this library item.",
        sourceExternalId: externalId,
      });
    } else if (!kept) {
      plan.skipped++;
    }
  }

  plan.designers = [...designers].map(([key, name]) => ({ key, name }));
  return plan;
}
