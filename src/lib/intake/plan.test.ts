import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { InboundMessage } from "./message";
import { classify } from "./parsers";
import type { Receipt } from "./parsers/types";
import { receiptPlan } from "./plan";

const message = JSON.parse(
  readFileSync(join(process.cwd(), "fixtures", "receipts", "shopify", "synthetic-default-template.json"), "utf8"),
) as InboundMessage;
const classified = classify(message);
const receipt = (classified.kind === "receipt" ? classified.receipt : null) as Receipt;

describe("receiptPlan", () => {
  it("makes one acquisition per pattern line, keyed by order number and line", () => {
    const plan = receiptPlan("m1", receipt, new Set(["example pattern co"]));
    expect(plan.problems).toEqual([]);
    expect(plan.acquisitions.map((a) => [a.lineItemKey, a.titleAsBought, a.method, a.formats])).toEqual([
      ["ex1001:1", "Ashton Top", "purchase", ["pdf"]],
      ["ex1001:2", "Jade Pants", "purchase", ["paper"]],
      ["ex1001:4", "Bucket Hat", "free", []],
    ]);
    expect(plan.patterns.map((p) => p.name)).toEqual(["Ashton Top", "Jade Pants", "Bucket Hat"]);
  });

  it("leaves fabric out, and asks about a missing format", () => {
    const plan = receiptPlan("m1", receipt, new Set(["example pattern co"]));
    expect(plan.acquisitions.some((a) => /fabric/i.test(a.titleAsBought))).toBe(false);
    expect(plan.reviews).toEqual([
      expect.objectContaining({
        field: "format",
        target: expect.objectContaining({ lineItemKey: "ex1001:4" }),
      }),
    ]);
  });

  it("asks rather than guesses when an unfamiliar shop's item doesn't say it's a pattern", () => {
    const plan = receiptPlan("m1", receipt, new Set());
    expect(plan.patterns.map((p) => p.name)).toEqual(["Ashton Top", "Jade Pants"]);
    expect(plan.reviews.find((r) => r.field === "contents")?.proposedValue).toBe("Bucket Hat");
  });

  it("is deterministic: the same receipt always plans the same keys", () => {
    expect(receiptPlan("m1", receipt, new Set())).toEqual(receiptPlan("m1", receipt, new Set()));
  });
});
