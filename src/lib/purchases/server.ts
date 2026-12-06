import "server-only";
import { requireOwner } from "../auth";
import { normalizeKey } from "../keys";
import { createSupabaseServerClient } from "../supabase/server";

export type OrderSummary = {
  id: string;
  merchant: string;
  orderNumber: string | null;
  orderedOn: string;
  status: "open" | "cancelled" | "closed";
  expectsShipment: boolean | null;
  lines: { title: string; variant: string | null; quantity: number; isPattern: boolean | null }[];
};

const LIMIT = 500;

/** Matches the search box against merchant, order number and item titles. */
export function matchesOrder(order: OrderSummary, query: string): boolean {
  const q = normalizeKey(query);
  if (!q) return true;
  const hay = [order.merchant, order.orderNumber, ...order.lines.map((l) => `${l.title} ${l.variant ?? ""}`)]
    .map((v) => normalizeKey(v) ?? "")
    .join(" | ");
  return q.split(" ").every((word) => hay.includes(word));
}

/** Order history, newest first: the owner's orders that aren't hidden. */
export async function readOrders(query = ""): Promise<{ orders: OrderSummary[]; total: number }> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { orders: [], total: 0 };
  const { data, error } = await supabase
    .from("orders")
    .select("id, order_number, ordered_on, status, expects_shipment, merchants(name), order_lines(position, title, variant, quantity, is_pattern)")
    .eq("owner_id", owner.id)
    .is("hidden_at", null)
    .order("ordered_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  if (error) throw new Error(`Couldn't read orders: ${error.message}`);
  type Row = {
    id: string;
    order_number: string | null;
    ordered_on: string;
    status: OrderSummary["status"];
    expects_shipment: boolean | null;
    merchants: { name: string } | null;
    order_lines: { position: number; title: string; variant: string | null; quantity: number; is_pattern: boolean | null }[];
  };
  const all = ((data ?? []) as unknown as Row[]).map(
    (r): OrderSummary => ({
      id: r.id,
      merchant: r.merchants?.name ?? "",
      orderNumber: r.order_number,
      orderedOn: r.ordered_on,
      status: r.status,
      expectsShipment: r.expects_shipment,
      lines: [...r.order_lines]
        .sort((a, b) => a.position - b.position)
        .map((l) => ({ title: l.title, variant: l.variant, quantity: l.quantity, isPattern: l.is_pattern })),
    }),
  );
  return { orders: all.filter((o) => matchesOrder(o, query)), total: all.length };
}
