import { describe, expect, it } from "vitest";
import { costUsd, receiptFromReading, type Reading } from "./fallback";
import type { InboundMessage } from "./message";

const message: InboundMessage = {
  messageId: "m1@example.com",
  from: "orders@example.com",
  fromName: "Example Pattern Studio",
  subject: "Your order 4471",
  receivedAt: "2026-12-05T10:00:00.000Z",
  text: "Thanks for shopping with Example Pattern Studio!\nOrder 4471\n\nMaple Dress PDF Pattern   $14.00\nCotton lawn, 2 yards   $24.00\n",
  html: null,
};

const reading = (over: Partial<Reading>): Reading => ({
  kind: "pattern_purchase",
  seller: "Example Pattern Studio",
  order_number: "4471",
  items: [
    { title: "Maple Dress PDF Pattern", price: 14, format: "pdf", is_pattern: true },
    { title: "Cotton lawn, 2 yards", price: 24, format: null, is_pattern: false },
  ],
  ...over,
});

describe("receiptFromReading", () => {
  it("keeps values the email states", () => {
    const result = receiptFromReading(reading({}), message);
    expect(result.kind).toBe("receipt");
    if (result.kind !== "receipt") return;
    expect(result.receipt).toMatchObject({ parser: "model", seller: "Example Pattern Studio", orderNumber: "4471", date: "2026-12-05" });
    expect(result.receipt.items.map((i) => [i.title, i.isPattern, i.formats])).toEqual([
      ["Maple Dress PDF Pattern", true, ["pdf"]],
      ["Cotton lawn, 2 yards", false, null],
    ]);
  });

  it("drops anything the email doesn't say: invented titles, sellers and order numbers", () => {
    const result = receiptFromReading(
      reading({
        seller: "Somebody Else",
        order_number: "9999",
        items: [
          { title: "Maple Dress PDF Pattern", price: 14, format: "pdf", is_pattern: true },
          { title: "Willow Top Pattern", price: 12, format: "pdf", is_pattern: true },
        ],
      }),
      message,
    );
    expect(result.kind).toBe("receipt");
    if (result.kind !== "receipt") return;
    expect(result.receipt.seller).toBe("Example Pattern Studio"); // from the From name, which is in the email
    expect(result.receipt.orderNumber).toBeNull();
    expect(result.receipt.items.map((i) => i.title)).toEqual(["Maple Dress PDF Pattern"]);
  });

  it("ignores a receipt the model says isn't for patterns", () => {
    const shop: InboundMessage = { ...message, fromName: "Example Clothing", text: "Example Clothing\nOrder 12\nLinen shirt $40" };
    expect(
      receiptFromReading(
        { kind: "not_pattern_purchase", seller: "Example Clothing", order_number: "12", items: [{ title: "Linen shirt", price: 40, format: null, is_pattern: false }] },
        shop,
      ),
    ).toEqual({ kind: "ignored", reason: "Not a pattern purchase." });
  });

  it("doesn't ignore an email when a line plainly says it's a pattern", () => {
    expect(receiptFromReading(reading({ kind: "not_pattern_purchase" }), message).kind).toBe("unreadable");
  });

  it("leaves unsure readings, and readings with no findable items, unreadable", () => {
    expect(receiptFromReading(reading({ kind: "unsure" }), message).kind).toBe("unreadable");
    expect(receiptFromReading(reading({ items: [{ title: "Nothing like this", price: 1, format: null, is_pattern: true }] }), message).kind).toBe(
      "unreadable",
    );
  });
});

describe("costUsd", () => {
  it("prices Haiku 5.5 tokens", () => {
    expect(costUsd(1_000_000, 0)).toBeCloseTo(0.1);
    expect(costUsd(0, 1_000_000)).toBeCloseTo(0.5);
    expect(costUsd(6_000, 300)).toBeCloseTo(0.00075);
  });
});

describe("product options aren't sewing patterns", () => {
  it("ignores a clothing receipt whose item has a 'Pattern: Floral' option", () => {
    const shop: InboundMessage = { ...message, fromName: "Example Clothing", text: "Example Clothing\nLinen shirt, Pattern: Floral $40" };
    const result = receiptFromReading(
      { kind: "not_pattern_purchase", seller: null, order_number: null, items: [{ title: "Linen shirt, Pattern: Floral", price: 40, format: null, is_pattern: false }] },
      shop,
    );
    expect(result.kind).toBe("ignored");
  });
});
