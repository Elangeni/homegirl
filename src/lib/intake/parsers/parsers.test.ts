import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { InboundMessage } from "../message";
import { classify } from "./index";

const fixture = (path: string) =>
  JSON.parse(readFileSync(join(process.cwd(), "fixtures", "receipts", path), "utf8")) as InboundMessage;

describe("shopify order confirmations", () => {
  const result = classify(fixture("shopify/synthetic-default-template.json"));

  it("reads the shop, order number, date and every line", () => {
    expect(result.kind).toBe("receipt");
    if (result.kind !== "receipt") return;
    expect(result.receipt).toMatchObject({
      parser: "shopify",
      seller: "Example Pattern Co.",
      orderNumber: "EX1001",
      date: "2026-12-04",
    });
    expect(result.receipt.items.map((i) => i.title)).toEqual([
      "Ashton Top",
      "Jade Pants",
      "Cotton Lawn Fabric",
      "Bucket Hat",
    ]);
  });

  it("reads formats, prices and whether each line is a pattern", () => {
    if (result.kind !== "receipt") throw new Error("not a receipt");
    const [top, pants, fabric, hat] = result.receipt.items;
    expect(top).toMatchObject({
      formats: ["pdf"],
      price: 14,
      isPattern: true,
      quantity: 1,
    });
    expect(pants).toMatchObject({
      formats: ["paper"],
      price: 22,
      isPattern: true,
    });
    expect(fabric).toMatchObject({
      formats: null,
      price: 18.5,
      isPattern: false,
    });
    expect(hat).toMatchObject({ formats: null, price: 0, isPattern: null });
  });
});

describe("gmail forwarding confirmation", () => {
  it("pulls out the confirmation link and code", () => {
    expect(classify(fixture("gmail-forwarding/synthetic-confirmation.json"))).toEqual({
      kind: "gmail_forwarding",
      confirmUrl: "https://mail-settings.google.com/mail/vf-EXAMPLE-PLACEHOLDER",
      code: "123456789",
      forwarder: "owner@example.com",
    });
  });
});

describe("anything else", () => {
  it("is unreadable rather than guessed", () => {
    const message: InboundMessage = {
      messageId: "x@example.com",
      from: "shop@example.com",
      fromName: "A Shop",
      subject: "Thanks for your order",
      receivedAt: "2026-12-04T00:00:00Z",
      text: "You bought: Something nice — $12",
      html: null,
    };
    expect(classify(message)).toEqual({
      kind: "unreadable",
      reason: "No parser recognizes this layout yet.",
    });
  });
});
