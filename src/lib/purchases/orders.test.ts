import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { emailText } from "../intake/fallback";
import type { InboundMessage } from "../intake/message";
import { classify } from "../intake/parsers";
import type { Receipt } from "../intake/parsers/types";
import { purchaseUpdateRole } from "../intake/parsers/updates";
import { expectsShipment, orderPlan } from "./orders";

const shopify = JSON.parse(
  readFileSync(join(process.cwd(), "fixtures/receipts/shopify/synthetic-default-template.json"), "utf8"),
) as InboundMessage;

const receipt = (items: Partial<Receipt["items"][number]>[], over: Partial<Receipt> = {}): Receipt => ({
  parser: "test",
  seller: "Example Shop",
  orderNumber: "#A-100",
  date: "2026-12-05",
  items: items.map((i) => ({ title: "Thing", quantity: 1, variant: null, price: null, formats: null, isPattern: null, ...i })),
  ...over,
});

describe("orderPlan", () => {
  it("files every line of a Shopify receipt, patterns and fabric alike", () => {
    const result = classify(shopify);
    if (result.kind !== "receipt") throw new Error("not a receipt");
    const plan = orderPlan(result.receipt, shopify, emailText(shopify))!;
    expect(plan).toMatchObject({ merchant: "Example Pattern Co.", merchantKey: "example pattern co", orderNumber: "EX1001", orderedOn: "2026-12-04" });
    expect(plan.lines.map((l) => [l.title, l.price, l.isPattern, l.lineItemKey])).toEqual([
      ["Ashton Top", 14, true, "ex1001:1"],
      ["Jade Pants", 22, true, "ex1001:2"],
      ["Cotton Lawn Fabric", 18.5, false, "ex1001:3"],
      ["Bucket Hat", 0, null, "ex1001:4"],
    ]);
  });

  it("strips the order number's '#', leaves out charges, and keys repeated lines apart", () => {
    const plan = orderPlan(
      receipt([{ title: "Linen shirt", variant: "M" }, { title: "Shipping", price: 5 }, { title: "Linen shirt", variant: "M" }, { title: "Sales tax" }]),
      { from: "orders@example.com" },
      "",
    )!;
    expect(plan.orderNumber).toBe("A-100");
    expect(plan.senderDomain).toBe("example.com");
    expect(plan.lines.map((l) => [l.lineKey, l.position])).toEqual([
      ["linen shirt m", 1],
      ["linen shirt m#2", 2],
    ]);
  });

  it("needs a seller", () => {
    expect(orderPlan(receipt([{ title: "Thing" }], { seller: " " }), { from: "a@b.c" }, "")).toBeNull();
  });
});

describe("expectsShipment", () => {
  it("is false when every line is digital", () => {
    expect(expectsShipment(receipt([{ title: "Maple Dress", formats: ["pdf"] }, { title: "Gift card" }, { title: "Shipping" }]), "Shipping: $0.00")).toBe(false);
  });
  it("is true when the email shows shipping, and null when it doesn't say", () => {
    const r = receipt([{ title: "Linen shirt" }]);
    expect(expectsShipment(r, "Shipping address\n[ADDRESS]")).toBe(true);
    expect(expectsShipment(r, "Shipping $5.00")).toBe(true);
    expect(expectsShipment(r, "Free shipping on orders over $50!")).toBeNull();
    expect(expectsShipment(r, "Thanks for your order")).toBeNull();
  });
});

describe("purchase updates", () => {
  it("recognizes shipping, delivery and cancellation subjects", () => {
    expect(purchaseUpdateRole("A shipment from order #1001 is on the way")).toBe("shipping_notice");
    expect(purchaseUpdateRole("Shipped: \"Linen shirt\"")).toBe("shipping_notice");
    expect(purchaseUpdateRole("Your package is out for delivery")).toBe("shipping_notice");
    expect(purchaseUpdateRole("Delivered: your package")).toBe("delivery_notice");
    expect(purchaseUpdateRole("Order #55 has been cancelled")).toBe("cancellation");
    expect(purchaseUpdateRole("Your refund has been processed")).toBe("cancellation");
  });

  it("leaves order confirmations to the receipt parsers", () => {
    expect(purchaseUpdateRole("Order #EX1001 confirmed")).toBeNull();
    expect(purchaseUpdateRole("Your Example Shop order")).toBeNull();
    expect(classify(shopify).kind).toBe("receipt");
    expect(classify({ ...shopify, subject: "A shipment from order #EX1001 is on the way" })).toEqual({ kind: "purchase_update", role: "shipping_notice" });
  });
});
