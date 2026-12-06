/**
 * Turns a parsed receipt into the same ImportPlan the seed import uses, so matching
 * (pattern number, aliases, designer + name), keyed upserts and manual-wins all come
 * from one writer (src/lib/seed/write.ts).
 */
import { normalizeKey } from "../keys";
import { parsePatternNumber, type ImportPlan, type PlannedAcquisition, type PlannedPattern } from "../seed/plan";
import type { Receipt } from "./parsers/types";

const BUNDLE = /\bbundle\b/i;

/**
 * The key of a receipt's line, shared by the Pattern Library acquisition and the
 * purchases order line, so the two records of one line can be linked.
 */
export function receiptLineItemKey(receipt: Receipt, index: number): string | null {
  const nameKey = normalizeKey(receipt.items[index]?.title);
  if (!nameKey) return null;
  return receipt.orderNumber ? `${receipt.orderNumber.toLowerCase()}:${index + 1}` : `${nameKey}:${index + 1}`;
}

export function receiptPlan(sourceExternalId: string, receipt: Receipt, knownDesignerKeys: Set<string>): ImportPlan {
  const plan: ImportPlan = {
    fileHash: sourceExternalId,
    sources: [],
    designers: [],
    patterns: [],
    acquisitions: [],
    reviews: [],
    problems: [],
  };
  const designerKey = normalizeKey(receipt.seller);
  if (!designerKey) {
    plan.problems.push("The receipt has no seller name.");
    return plan;
  }
  plan.sources.push({
    externalId: sourceExternalId,
    rowNumber: 0,
    reference: null,
    notes: null,
    raw: {},
  });
  plan.designers.push({ key: designerKey, name: receipt.seller });
  const knownSeller = knownDesignerKeys.has(designerKey);
  const patterns = new Map<string, PlannedPattern>();

  receipt.items.forEach((item, index) => {
    // Fabric, notions, shipping: not part of the pattern library.
    if (item.isPattern === false) return;
    const nameKey = normalizeKey(item.title);
    const lineItemKey = receiptLineItemKey(receipt, index);
    if (!nameKey || !lineItemKey) return;
    const isBundle = BUNDLE.test(item.title);
    const acquisition: PlannedAcquisition = {
      sourceExternalId,
      lineItemKey,
      titleAsBought: item.title,
      releaseType: isBundle ? "bundle" : "single",
      acquiredOn: receipt.date,
      method: item.price === 0 ? "free" : "purchase",
      collection: null,
      price: item.price,
      seller: receipt.seller,
      orderNumber: receipt.orderNumber,
      contentsStatus: isBundle ? "unidentified" : "resolved",
      patternKey: null,
      formats: item.formats ?? [],
    };
    plan.acquisitions.push(acquisition);
    const target = {
      kind: "acquisition" as const,
      sourceExternalId,
      lineItemKey,
    };

    if (isBundle) {
      plan.reviews.push({
        target,
        field: "contents",
        proposedValue: null,
        reason: "Bundle contents aren't identified yet.",
        sourceExternalId,
      });
      return;
    }
    // An unfamiliar shop selling something that doesn't say it's a pattern: ask, don't guess.
    if (item.isPattern === null && !knownSeller) {
      plan.reviews.push({
        target,
        field: "contents",
        proposedValue: item.title,
        reason: `Is “${item.title}” from ${receipt.seller} a pattern? The receipt doesn't say.`,
        sourceExternalId,
      });
      return;
    }
    if (!item.formats) {
      plan.reviews.push({
        target,
        field: "format",
        proposedValue: null,
        reason: "The receipt doesn't say whether this is a PDF or paper.",
        sourceExternalId,
      });
    }

    const number = parsePatternNumber(item.title);
    const key = number ? `${designerKey}#${number.toLowerCase()}` : `${designerKey}:${nameKey}`;
    let pattern = patterns.get(key);
    if (!pattern) {
      pattern = {
        key,
        designerKey,
        name: item.title,
        patternNumber: number,
        category: null,
        audience: null,
        sizeRange: null,
        aliases: [item.title],
        fieldSources: {
          name: sourceExternalId,
          designer: sourceExternalId,
          ...(number ? { pattern_number: sourceExternalId } : {}),
        },
      };
      patterns.set(key, pattern);
      plan.patterns.push(pattern);
    }
    acquisition.patternKey = pattern.key;
  });
  return plan;
}
