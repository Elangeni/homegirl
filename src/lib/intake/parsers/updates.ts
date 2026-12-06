/**
 * Shipping, delivery and cancellation emails, recognized by their subject line.
 * They aren't receipts: they're kept, unread, for Deliveries (milestone 2), and
 * never sent to the model. Checked before the receipt parsers, so a shop's shipping
 * email that repeats the order's lines isn't filed as a second purchase.
 */
import type { InboundMessage } from "../message";
import type { Classified, Parser, PurchaseUpdateRole } from "./types";

const RULES: [PurchaseUpdateRole, RegExp][] = [
  ["cancellation", /\bcancel(?:l)?ed\b|\bcancellation\b|\brefund(?:ed)?\b/i],
  ["delivery_notice", /\bdelivered\b/i],
  [
    "shipping_notice",
    /\bshipped\b|\bhas shipped\b|\bon (?:its|the) way\b|\bout for delivery\b|\bin transit\b|\bshipment\b|\bshipping (?:confirmation|update|notification)\b|\btracking (?:number|info|information)\b/i,
  ],
];

export function purchaseUpdateRole(subject: string): PurchaseUpdateRole | null {
  for (const [role, pattern] of RULES) if (pattern.test(subject)) return role;
  return null;
}

function parse(message: InboundMessage): Classified | null {
  const role = purchaseUpdateRole(message.subject);
  return role ? { kind: "purchase_update", role } : null;
}

export const purchaseUpdates: Parser = {
  name: "purchase-updates",
  description: "Shipping, delivery and cancellation emails (kept for Deliveries)",
  parse,
};
