import type { Metadata } from "next";
import { Suspense } from "react";
import { readOrders, type OrderSummary } from "@/lib/purchases/server";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Deliveries" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "5 Dec 2026", from the stored calendar date (no time zone shift). */
function day(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function items(order: OrderSummary) {
  const n = order.lines.reduce((sum, l) => sum + l.quantity, 0);
  return n === 1 ? "1 item" : `${n} items`;
}

function OrderRow({ order }: { order: OrderSummary }) {
  const tags = [
    order.status === "cancelled" ? "Cancelled" : null,
    order.expectsShipment === false ? "Digital" : null,
  ].filter(Boolean);
  return (
    <li className={styles.order}>
      <div className={styles.orderHead}>
        <span className={styles.merchant}>{order.merchant}</span>
        {tags.map((t) => (
          <span key={t} className={styles.tag}>
            {t}
          </span>
        ))}
      </div>
      <span className={styles.meta}>
        {[day(order.orderedOn), order.orderNumber ? `Order ${order.orderNumber}` : null, order.lines.length ? items(order) : null]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {order.lines.length ? (
        <ul className={styles.lines}>
          {order.lines.map((l, i) => (
            <li key={i}>
              {l.title}
              {l.variant ? <span className={styles.variant}> · {l.variant}</span> : null}
              {l.quantity > 1 ? <span className={styles.variant}> × {l.quantity}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

async function Orders({ searchParams }: { searchParams: PageProps<"/deliveries">["searchParams"] }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 200) : "";
  const { orders, total } = await readOrders(q);
  if (!total) {
    return (
      <Notice title="No orders yet">
        Order confirmations forwarded to Homegirl appear here on their own. Pattern receipts already filed show up after the next
        nightly run.
      </Notice>
    );
  }
  return (
    <>
      <form className={styles.search} role="search" action="/deliveries">
        <label htmlFor="order-search" className="visually-hidden">
          Search orders
        </label>
        <input
          id="order-search"
          className={styles.searchInput}
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Search shop, item or order number"
        />
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>
      <section className={styles.history} aria-labelledby="order-history">
        <h2 id="order-history" className={styles.heading}>
          Order history
        </h2>
        {orders.length ? (
          <ul className={styles.orders}>
            {orders.map((o) => (
              <OrderRow key={o.id} order={o} />
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>No orders match “{q}”.</p>
        )}
      </section>
    </>
  );
}

// Purchases & Deliveries, milestone 1: orders filed from email. Delivery groups
// and tracking arrive in milestone 2; there are no totals or spending figures.
export default function DeliveriesPage(props: PageProps<"/deliveries">) {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <PageHeader eyebrow="Deliveries" title="What you’ve ordered." />
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Orders searchParams={props.searchParams} />
        </Suspense>
      </PageContent>
    </>
  );
}
