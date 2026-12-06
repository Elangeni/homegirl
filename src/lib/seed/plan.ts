/**
 * Seed catalog import, planning half: turns the exported CSV into the records
 * it implies, without touching the database. Pure and deterministic, so the
 * same file always yields the same plan (see write.ts for the keyed upserts).
 *
 * What the CSV means (from the spec's analysis of it):
 * - One row = one item on one receipt email → one source and one acquisition.
 * - "format" mixes file type and access: split into copy formats, method and membership.
 * - "Numbered patterns", "Bundles" and "Kids" aren't garment categories.
 * - Big 4 numbers (M8156, ME2058 – Misses' Coat) go in pattern_number.
 * - Size ranges sit in notes; other notes are import caveats kept on the source.
 * - Bundles with unknown contents and truncated titles stay acquisitions, flagged for review.
 */
import { normalizeKey } from "../keys";
import { parseCsvRecords } from "./csv";

export const SEED_COLUMNS = ["name", "brand", "category", "date", "format", "notes", "source_email"] as const;

export type CopyFormat = "pdf" | "paper";
export type ReleaseType = "single" | "bundle" | "subscription_release" | "serialized_release";
export type AcquisitionMethod = "purchase" | "membership" | "free" | "gift";

export type PatternField =
  | "name"
  | "craft"
  | "designer"
  | "pattern_number"
  | "category"
  | "audience"
  | "size_range"
  | DetailField;

/** Fields only some sources state (Ravelry, for now). Never guessed. */
export type DetailField = "description" | "product_url" | "yarn_weight" | "yardage" | "needle_sizes" | "hook_sizes" | "gauge";

export type PlannedSource = {
  externalId: string;
  rowNumber: number;
  reference: string | null;
  notes: string | null;
  raw: Record<string, string>;
};

export type PlannedDesigner = { key: string; name: string };

export type PlannedPattern = {
  key: string;
  designerKey: string;
  name: string;
  patternNumber: string | null;
  category: string | null;
  audience: "adult" | "kids" | null;
  sizeRange: string | null;
  /** Stated by the source; when absent the writer uses the designer's only craft, else sewing. */
  craft?: "sewing" | "knitting" | "crochet";
  /** Ravelry's pattern ID: the strongest matching key when the source has one. */
  ravelryPatternId?: number;
  /** Description, yarn weight, gauge and so on, as the source states them. */
  details?: Partial<Record<DetailField, string>>;
  /** Every title this pattern was bought under, saved as alias keys for later matching. */
  aliases: string[];
  /** Which seed row supplied each field that has a value. */
  fieldSources: Partial<Record<PatternField, string>>;
};

export type PlannedAcquisition = {
  sourceExternalId: string;
  lineItemKey: string;
  titleAsBought: string;
  releaseType: ReleaseType;
  acquiredOn: string | null;
  method: AcquisitionMethod;
  collection: string | null;
  price: number | null;
  /** Who sold it and the order number, when a receipt says; the seed CSV has neither. */
  seller?: string | null;
  orderNumber?: string | null;
  currency?: string | null;
  contentsStatus: "resolved" | "unidentified";
  /** The library entry this acquisition gave copies of; null while it awaits review. */
  patternKey: string | null;
  formats: CopyFormat[];
};

export type PlannedReview = {
  target: { kind: "acquisition"; sourceExternalId: string; lineItemKey: string } | { kind: "pattern"; patternKey: string };
  field: string;
  proposedValue: string | null;
  reason: string;
  sourceExternalId: string;
};

export type ImportPlan = {
  fileHash: string;
  sources: PlannedSource[];
  designers: PlannedDesigner[];
  patterns: PlannedPattern[];
  acquisitions: PlannedAcquisition[];
  reviews: PlannedReview[];
  /** Anything that stops the import: missing columns, unknown formats, bad dates. */
  problems: string[];
};

export type FormatRule = { formats: CopyFormat[]; method: AcquisitionMethod; release?: ReleaseType; collection?: string; price?: number };

const FORMAT_RULES: Record<string, FormatRule> = {
  pdf: { formats: ["pdf"], method: "purchase" },
  paper: { formats: ["paper"], method: "purchase" },
  "pdf paper": { formats: ["pdf", "paper"], method: "purchase" },
  "free pdf": { formats: ["pdf"], method: "free", price: 0 },
  // Membership patterns count as owned; their copies are PDF.
  crew: { formats: ["pdf"], method: "membership", release: "subscription_release", collection: "Closet Core Crew" },
  "club 0": { formats: ["pdf"], method: "membership", release: "subscription_release", collection: "Cashmerette Club", price: 0 },
};

/** Seed "categories" that describe something else and so aren't garment categories. */
const NOT_A_CATEGORY = new Set(["numbered patterns", "bundles", "kids"]);

const PATTERN_NUMBER = /^([A-Z]{1,2}\d{3,5})(?=$|\s)/;
const BUNDLE = /\bbundle\b/i;
const TRUNCATED = /…|\.\.\.\)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// A size range is any note segment with a range in it: "Sizes B–M", "0–20", "12 months–teen 14".
const SIZE_SEGMENT = /[–—]|\d\s*-\s*\d|\b[A-Z0-9]{1,4}\s*-\s*[A-Z0-9]{1,4}\b/;

/** Size range from the notes, or null. Leading "Size"/"Sizes" is dropped; units like "US" stay. */
export function parseSizeRange(notes: string): string | null {
  const segments = notes
    .split(",")
    .map((s) => s.trim())
    .filter((s) => SIZE_SEGMENT.test(s))
    .map((s) => s.replace(/^sizes?\s+/i, "").trim())
    .filter(Boolean);
  return segments.length ? segments.join(", ") : null;
}

/** Copy formats, method and membership a seed "format" value stands for, or null if unknown. */
export function formatRuleFor(format: string): FormatRule | null {
  return FORMAT_RULES[normalizeKey(format) ?? ""] ?? null;
}

/** The seed "category" as a garment category, or null when it describes something else. */
export function seedCategory(category: string): string | null {
  return NOT_A_CATEGORY.has(normalizeKey(category) ?? "") ? null : category || null;
}

/** "kids" when the seed row says so, else unknown. */
export function seedAudience(category: string, name: string): "kids" | null {
  return normalizeKey(category) === "kids" || /^kids\b/i.test(name) ? "kids" : null;
}

export function parsePatternNumber(name: string): string | null {
  return name.match(PATTERN_NUMBER)?.[1] ?? null;
}

function patternKeyFor(designerKey: string, name: string, number: string | null) {
  return number ? `${designerKey}#${number.toLowerCase()}` : `${designerKey}:${normalizeKey(name)}`;
}

export function planSeedImport(text: string, fileHash: string): ImportPlan {
  const plan: ImportPlan = { fileHash, sources: [], designers: [], patterns: [], acquisitions: [], reviews: [], problems: [] };
  const { header, records } = parseCsvRecords(text);

  const missing = SEED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) {
    plan.problems.push(`The file is missing these columns: ${missing.join(", ")}.`);
    return plan;
  }

  const designers = new Map<string, PlannedDesigner>();
  const patternsByKey = new Map<string, PlannedPattern>();
  const patternsByName = new Map<string, PlannedPattern>();

  records.forEach((record, index) => {
    const rowNumber = index + 2; // 1-based, after the header row
    const name = record.name;
    const brand = record.brand;
    const designerKey = normalizeKey(brand);
    const nameKey = normalizeKey(name);
    if (!designerKey || !nameKey) {
      plan.problems.push(`Row ${rowNumber} has no ${designerKey ? "name" : "brand"}.`);
      return;
    }
    const rule = formatRuleFor(record.format);
    if (!rule) {
      plan.problems.push(`Row ${rowNumber} has a format I don't recognize: "${record.format}".`);
      return;
    }
    if (record.date && !DATE.test(record.date)) {
      plan.problems.push(`Row ${rowNumber} has a date that isn't YYYY-MM-DD: "${record.date}".`);
      return;
    }

    const source: PlannedSource = {
      externalId: `${fileHash}:${rowNumber}`,
      rowNumber,
      reference: record.source_email || null,
      notes: record.notes || null,
      raw: { ...record },
    };
    plan.sources.push(source);

    if (!designers.has(designerKey)) designers.set(designerKey, { key: designerKey, name: brand });

    const category = seedCategory(record.category);
    const audience = seedAudience(record.category, name);
    const isBundle = normalizeKey(record.category) === "bundles" || BUNDLE.test(name);
    const isTruncated = TRUNCATED.test(name) || /truncated/i.test(record.notes);

    const acquisition: PlannedAcquisition = {
      sourceExternalId: source.externalId,
      lineItemKey: nameKey,
      titleAsBought: name,
      releaseType: isBundle ? "bundle" : (rule.release ?? "single"),
      acquiredOn: record.date || null,
      method: rule.method,
      collection: rule.collection ?? null,
      price: rule.price ?? null,
      contentsStatus: isBundle ? "unidentified" : "resolved",
      patternKey: null,
      formats: rule.formats,
    };
    plan.acquisitions.push(acquisition);
    const acquisitionTarget = { kind: "acquisition" as const, sourceExternalId: source.externalId, lineItemKey: nameKey };

    if (isBundle) {
      plan.reviews.push({
        target: acquisitionTarget,
        field: "contents",
        proposedValue: null,
        reason: "Bundle contents aren't identified yet, so it has no library entries.",
        sourceExternalId: source.externalId,
      });
      return;
    }
    if (isTruncated) {
      plan.reviews.push({
        target: acquisitionTarget,
        field: "title_as_bought",
        proposedValue: null,
        reason: "The title was cut off on the receipt, so it has no library entry yet.",
        sourceExternalId: source.externalId,
      });
      return;
    }

    // One pattern, one library entry: match on designer + number, then designer + name.
    const number = parsePatternNumber(name);
    const key = patternKeyFor(designerKey, name, number);
    let pattern = patternsByKey.get(key) ?? patternsByName.get(`${designerKey}:${nameKey}`);
    const sizeRange = record.notes ? parseSizeRange(record.notes) : null;

    if (!pattern) {
      pattern = {
        key,
        designerKey,
        name,
        patternNumber: number,
        category,
        audience,
        sizeRange,
        craft: "sewing",
        aliases: [],
        fieldSources: {},
      };
      for (const field of ["name", "craft", "designer", "pattern_number", "category", "audience", "size_range"] as const) {
        const value = { name, craft: "sewing", designer: brand, pattern_number: number, category, audience, size_range: sizeRange }[field];
        if (value) pattern.fieldSources[field] = source.externalId;
      }
      patternsByKey.set(key, pattern);
      plan.patterns.push(pattern);
    } else {
      // A repeat purchase or another format: fill blanks, send disagreements to review.
      const incoming = { category, audience, sizeRange } as const;
      const fieldNames = { category: "category", audience: "audience", sizeRange: "size_range" } as const;
      for (const prop of ["category", "audience", "sizeRange"] as const) {
        const value = incoming[prop];
        if (!value) continue;
        if (!pattern[prop]) {
          (pattern as Record<typeof prop, string | null>)[prop] = value;
          pattern.fieldSources[fieldNames[prop]] = source.externalId;
        } else if (pattern[prop] !== value) {
          plan.reviews.push({
            target: { kind: "pattern", patternKey: pattern.key },
            field: fieldNames[prop],
            proposedValue: value,
            reason: "Two seed rows disagree.",
            sourceExternalId: source.externalId,
          });
        }
      }
    }
    patternsByName.set(`${designerKey}:${nameKey}`, pattern);
    if (!pattern.aliases.includes(name)) pattern.aliases.push(name);
    acquisition.patternKey = pattern.key;
  });

  plan.designers = [...designers.values()];
  return plan;
}
