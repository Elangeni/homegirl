/**
 * Orders from email (Purchases & Deliveries, milestone 1). A receipt read by any
 * parser, or by the model fallback, becomes one order with its lines. The plan is
 * pure; the writer is keyed, so re-reading an email changes nothing:
 *
 *   merchant   (owner, normalized name)
 *   order      (owner, merchant, normalized order number | 'src:' + source id)
 *   line       (order, normalized title + variant, '#n' for repeats)
 *   provenance (order, source)
 *
 * Values are copied from the receipt as printed; nothing is inferred or invented.
 * Fields the owner has set by hand (manual_fields) are never overwritten.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InboundMessage } from "../intake/message";
import type { Receipt } from "../intake/parsers/types";
import { receiptLineItemKey } from "../intake/plan";
import { normalizeKey } from "../keys";

export type PlannedLine = {
  lineKey: string;
  position: number;
  title: string;
  variant: string | null;
  quantity: number;
  price: number | null;
  isPattern: boolean | null;
  /** The matching Pattern Library acquisition's line_item_key. */
  lineItemKey: string | null;
};

export type OrderPlan = {
  merchant: string;
  merchantKey: string;
  senderDomain: string | null;
  orderNumber: string | null;
  orderedOn: string;
  expectsShipment: boolean | null;
  lines: PlannedLine[];
};

/** Receipt rows that aren't things bought: charges and totals. */
const NOT_A_PRODUCT = /^\s*(shipping|delivery|postage|handling|sales tax|tax|vat|gst|discount|coupon|subtotal|total|order total)\b/i;
/** Lines that never ship. */
const DIGITAL = /\bgift ?card\b|\be-?gift\b|\bdigital\b|\bdownload(able)?\b|\bpdf\b|\be-?book\b|\binstant\b/i;
/** The receipt shows that something will be shipped. */
const SHIPPING_SHOWN =
  /\bship(ping)?\s+(to|address|method|via)\b|\bdelivery\s+(address|method)\b|\bshipping\s*(cost|fee|charge)?\s*[:$£€]|\bshipping\s+&\s+handling\b/i;

/**
 * Does this order expect a parcel? false when every line is digital, true when the
 * email shows shipping, null when it says neither.
 */
export function expectsShipment(receipt: Receipt, emailText: string): boolean | null {
  const lines = receipt.items.filter((i) => !NOT_A_PRODUCT.test(i.title));
  const digital = (i: Receipt["items"][number]) =>
    DIGITAL.test(`${i.title} ${i.variant ?? ""}`) || (i.formats?.length === 1 && i.formats[0] === "pdf");
  if (lines.length && lines.every(digital)) return false;
  if (SHIPPING_SHOWN.test(emailText)) return true;
  return null;
}

export function orderPlan(receipt: Receipt, message: Pick<InboundMessage, "from">, emailText: string): OrderPlan | null {
  const merchantKey = normalizeKey(receipt.seller);
  if (!merchantKey) return null;
  const seen = new Map<string, number>();
  const lines: PlannedLine[] = [];
  receipt.items.forEach((item, index) => {
    if (NOT_A_PRODUCT.test(item.title)) return;
    const base = normalizeKey(`${item.title} ${item.variant ?? ""}`);
    if (!base) return;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    lines.push({
      lineKey: n === 1 ? base : `${base}#${n}`,
      position: lines.length + 1,
      title: item.title.trim(),
      variant: item.variant?.trim() || null,
      quantity: item.quantity > 0 ? item.quantity : 1,
      price: item.price,
      isPattern: item.isPattern,
      lineItemKey: receiptLineItemKey(receipt, index),
    });
  });
  const domain = message.from.split("@")[1]?.toLowerCase().trim() || null;
  return {
    merchant: receipt.seller.trim(),
    merchantKey,
    senderDomain: domain,
    orderNumber: receipt.orderNumber?.replace(/^#/, "").trim() || null,
    orderedOn: receipt.date,
    expectsShipment: expectsShipment(receipt, emailText),
    lines,
  };
}

function check<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`Couldn't ${what}: ${result.error.message}`);
  return result.data as T;
}

export type OrderWrite = { orderId: string; newOrder: boolean; newLines: number };

/** Files one order from one email. Safe to run again for the same email. */
export async function writeOrder(
  supabase: SupabaseClient,
  ownerId: string,
  sourceId: string,
  plan: OrderPlan,
): Promise<OrderWrite> {
  // Merchant: keyed on the normalized name.
  check(
    await supabase
      .from("merchants")
      .upsert({ owner_id: ownerId, name: plan.merchant }, { onConflict: "owner_id,normalized_name", ignoreDuplicates: true }),
    "save the merchant",
  );
  const merchant = check<{ id: string; sender_domains: string[] }>(
    await supabase
      .from("merchants")
      .select("id, sender_domains")
      .eq("owner_id", ownerId)
      .eq("normalized_name", plan.merchantKey)
      .single(),
    "read the merchant",
  );
  if (plan.senderDomain && !merchant.sender_domains.includes(plan.senderDomain)) {
    check(
      await supabase
        .from("merchants")
        .update({ sender_domains: [...merchant.sender_domains, plan.senderDomain].sort() })
        .eq("id", merchant.id),
      "note the merchant's sender",
    );
  }

  // Order: keyed on merchant + order number, or on this email when there is no number.
  const orderKey = (plan.orderNumber && normalizeKey(plan.orderNumber)) || `src:${sourceId}`;
  const inserted = check<{ id: string }[]>(
    await supabase
      .from("orders")
      .upsert(
        {
          owner_id: ownerId,
          merchant_id: merchant.id,
          order_key: orderKey,
          order_number: plan.orderNumber,
          ordered_on: plan.orderedOn,
          expects_shipment: plan.expectsShipment,
        },
        { onConflict: "owner_id,merchant_id,order_key", ignoreDuplicates: true },
      )
      .select("id"),
    "save the order",
  );
  const order = check<{
    id: string;
    order_number: string | null;
    ordered_on: string;
    expects_shipment: boolean | null;
    manual_fields: string[];
  }>(
    await supabase
      .from("orders")
      .select("id, order_number, ordered_on, expects_shipment, manual_fields")
      .eq("owner_id", ownerId)
      .eq("merchant_id", merchant.id)
      .eq("order_key", orderKey)
      .single(),
    "read the order",
  );
  const newOrder = inserted.length > 0;

  // A later email for the same order fills blanks; the earliest date stands; hand edits win.
  if (!newOrder) {
    const manual = new Set(order.manual_fields);
    const patch: Record<string, unknown> = {};
    if (!manual.has("order_number") && !order.order_number && plan.orderNumber) patch.order_number = plan.orderNumber;
    if (!manual.has("ordered_on") && plan.orderedOn < order.ordered_on) patch.ordered_on = plan.orderedOn;
    if (!manual.has("expects_shipment") && order.expects_shipment === null && plan.expectsShipment !== null)
      patch.expects_shipment = plan.expectsShipment;
    if (Object.keys(patch).length) check(await supabase.from("orders").update(patch).eq("id", order.id), "update the order");
  }

  // Lines: keyed on the line itself; an existing line is left as it is.
  let newLines = 0;
  if (plan.lines.length) {
    const lines = check<{ id: string }[]>(
      await supabase
        .from("order_lines")
        .upsert(
          plan.lines.map((l) => ({
            owner_id: ownerId,
            order_id: order.id,
            line_key: l.lineKey,
            position: l.position,
            title: l.title,
            variant: l.variant,
            quantity: l.quantity,
            price: l.price,
            is_pattern: l.isPattern,
          })),
          { onConflict: "order_id,line_key", ignoreDuplicates: true },
        )
        .select("id"),
      "save the order's lines",
    );
    newLines = lines.length;
  }

  check(
    await supabase
      .from("order_sources")
      .upsert(
        { owner_id: ownerId, order_id: order.id, source_id: sourceId, role: "order_confirmation" },
        { onConflict: "order_id,source_id", ignoreDuplicates: true },
      ),
    "note where the order came from",
  );
  return { orderId: order.id, newOrder, newLines };
}

/**
 * Links each pattern line to the Pattern Library acquisition filed from the same
 * receipt line: the same source, or the same seller + order number seen elsewhere.
 */
export async function linkAcquisitions(
  supabase: SupabaseClient,
  ownerId: string,
  sourceId: string,
  orderId: string,
  plan: OrderPlan,
): Promise<number> {
  const wanted = plan.lines.filter((l) => l.isPattern !== false && l.lineItemKey);
  if (!wanted.length) return 0;
  type Acq = { id: string; line_item_key: string; seller: string | null };
  const rows = check<Acq[]>(
    await supabase.from("acquisitions").select("id, line_item_key, seller").eq("owner_id", ownerId).eq("source_id", sourceId),
    "read the receipt's acquisitions",
  );
  if (plan.orderNumber) {
    const elsewhere = check<Acq[]>(
      await supabase
        .from("acquisitions")
        .select("id, line_item_key, seller")
        .eq("owner_id", ownerId)
        .eq("order_number", plan.orderNumber),
      "read the order's acquisitions",
    );
    rows.push(...elsewhere.filter((a) => normalizeKey(a.seller) === plan.merchantKey));
  }
  const byKey = new Map<string, string>();
  for (const a of rows) if (!byKey.has(a.line_item_key)) byKey.set(a.line_item_key, a.id);

  let linked = 0;
  for (const line of wanted) {
    const acquisitionId = byKey.get(line.lineItemKey!);
    if (!acquisitionId) continue;
    const updated = check<{ id: string }[]>(
      await supabase
        .from("order_lines")
        .update({ acquisition_id: acquisitionId })
        .eq("order_id", orderId)
        .eq("line_key", line.lineKey)
        .is("acquisition_id", null)
        .select("id"),
      "link a pattern line",
    );
    linked += updated.length;
  }
  return linked;
}
