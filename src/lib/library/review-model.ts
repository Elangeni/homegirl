/**
 * What the owner thinks of a pattern. Pure, so the same rules apply on the page and in
 * tests. Every part is optional: a rating that isn't there is unrated, never zero, and
 * the overall rating is chosen, never worked out from the detailed ones.
 */
import type { Outcome } from "../outcome";

export type MakeAgain = "yes" | "maybe" | "no";

export type PatternReview = {
  rating: number | null;
  instructions: number | null;
  fit: number | null;
  techniques: number | null;
  garment: number | null;
  makeAgain: MakeAgain | null;
  review: string | null;
  futureNotes: string | null;
  alterations: string | null;
};

export const NO_REVIEW: PatternReview = {
  rating: null,
  instructions: null,
  fit: null,
  techniques: null,
  garment: null,
  makeAgain: null,
  review: null,
  futureNotes: null,
  alterations: null,
};

export const MAKE_AGAIN: { value: MakeAgain; label: string }[] = [
  { value: "yes", label: "Yes" },
  { value: "maybe", label: "Maybe" },
  { value: "no", label: "No" },
];

export const DETAIL_RATINGS = [
  { field: "instructions", label: "Instruction quality" },
  { field: "fit", label: "Fit and sizing" },
  { field: "techniques", label: "Construction techniques" },
  { field: "garment", label: "Finished garment" },
] as const;

export const REVIEW_TEXTS = [
  { field: "review", label: "Review" },
  { field: "futureNotes", label: "Notes for next time" },
  { field: "alterations", label: "Recommended alterations" },
] as const;

const RATING_FIELDS = new Set<string>(["rating", ...DETAIL_RATINGS.map((r) => r.field)]);
const TEXT_LABEL = new Map<string, string>(REVIEW_TEXTS.map((t) => [t.field, t.label]));
const MAX_TEXT = 20000;

/** 1 to 5 stars, in halves. */
export function isPatternRating(n: unknown): n is number {
  return typeof n === "number" && n >= 1 && n <= 5 && Number.isInteger(n * 2);
}

/** Checks the parts present in input; anything left out stays as it was saved. */
export function cleanReview(input: unknown): Outcome<Partial<PatternReview>> {
  if (typeof input !== "object" || input === null) return { ok: false, error: "Reload the page and try again." };
  const out: Record<string, unknown> = {};
  for (const [field, raw] of Object.entries(input)) {
    if (raw === undefined) continue;
    if (RATING_FIELDS.has(field)) {
      if (raw !== null && !isPatternRating(raw)) return { ok: false, error: "Ratings go from 1 to 5 stars, in halves." };
      out[field] = raw;
    } else if (field === "makeAgain") {
      if (raw !== null && !MAKE_AGAIN.some((m) => m.value === raw)) return { ok: false, error: "Choose yes, maybe or no." };
      out[field] = raw;
    } else if (TEXT_LABEL.has(field)) {
      const text = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
      if (text.length > MAX_TEXT) return { ok: false, error: `“${TEXT_LABEL.get(field)}” is limited to 20,000 characters.` };
      out[field] = text || null;
    } else {
      return { ok: false, error: "Reload the page and try again." };
    }
  }
  return { ok: true, value: out as Partial<PatternReview> };
}

/** Only what the owner changed, so saving never writes over anything they left alone. */
export function reviewChanges<T extends Partial<PatternReview>>(before: T, after: T): Partial<T> {
  const same = (a: unknown, b: unknown) => (typeof a === "string" ? a.trim() || null : a) === (typeof b === "string" ? b.trim() || null : b);
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => !same(v, before[k as keyof T]))) as Partial<T>;
}

export const hasReview = (r: PatternReview) => Object.values(r).some((v) => v !== null);
