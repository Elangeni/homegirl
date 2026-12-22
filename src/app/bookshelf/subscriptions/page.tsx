import type { Metadata } from "next";
import { Suspense } from "react";
import type { Subscription } from "@/lib/bookshelf/data";
import { BILLING, formatDate, relativeDay, type ShelfBook } from "@/lib/bookshelf/model";
import { readShelf, readSubscriptions, todayHere } from "@/lib/bookshelf/server";
import { money, subscriptionStats } from "@/lib/bookshelf/subscriptions";
import { PageContent } from "@/ui/PageContent";
import lists from "../_ui/lists.module.css";
import { Empty, Loading, Section, ShelfHeader } from "../_ui/Page";
import { PriceButton, SubscriptionButton } from "../_ui/records";
import { NewSubscription } from "./NewSubscription";

export const metadata: Metadata = { title: "Subscriptions" };

function One({ subscription: s, books, today }: { subscription: Subscription; books: ShelfBook[]; today: string }) {
  const stats = subscriptionStats(s, books, today);
  const cost = (n: number) => money(n, s.currency);
  const every = BILLING.find((b) => b.value === String(s.billingMonths))?.label ?? `Every ${s.billingMonths} months`;
  return (
    <Section title={s.name}>
      <p>
        {stats.active
          ? `Active since ${formatDate(s.startedOn)}. ${s.canceledOn ? `Ends ${formatDate(s.canceledOn)}.` : stats.renewsOn ? `Renews ${formatDate(stats.renewsOn)}, ${relativeDay(stats.renewsOn, today)}.` : ""}`
          : `${formatDate(s.startedOn)} to ${formatDate(s.canceledOn)}.`}{" "}
        {every}
        {stats.currentPrice === null ? "" : `, ${cost(stats.currentPrice)}`}.
      </p>
      <dl className={lists.facts}>
        <div>
          <dd>{stats.finished}</dd>
          <dt>finished with it</dt>
        </div>
        <div>
          <dd>{stats.abandoned}</dd>
          <dt>put down</dt>
        </div>
        <div>
          <dd>{cost(stats.spent)}</dd>
          <dt>spent so far</dt>
        </div>
        {stats.costPerFinished === null ? null : (
          <div>
            <dd>{cost(stats.costPerFinished)}</dd>
            <dt>per finished book</dt>
          </div>
        )}
      </dl>
      {stats.unpriced ? (
        <p className={lists.quiet}>
          {stats.unpriced === 1 ? "One charge has" : `${stats.unpriced} charges have`} no price recorded for {stats.unpriced === 1 ? "its" : "their"} date, so the total leaves {stats.unpriced === 1 ? "it" : "them"} out and there’s no cost per book. Add the price that applied then.
        </p>
      ) : null}
      {s.notes ? <p className={lists.words}>{s.notes}</p> : null}
      <details className={lists.fold}>
        <summary>Price history and charges</summary>
        {s.prices.length ? (
          <table className={lists.table}>
            <thead>
              <tr>
                <th scope="col">From</th>
                <th scope="col">Price</th>
                <th scope="col">Kind</th>
                <th scope="col">
                  <span className="visually-hidden">Change it</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {s.prices.map((p) => (
                <tr key={p.id}>
                  <td>{formatDate(p.startsOn)}</td>
                  <td>{cost(p.amount)}</td>
                  <td>
                    {p.promotional ? "Promotional" : "Regular"}
                    {p.coversMonths ? `, one charge for ${p.coversMonths} months` : ""}
                  </td>
                  <td>
                    <PriceButton subscriptionId={s.id} price={p} label={`Edit the price from ${formatDate(p.startsOn)}`}>
                      Edit
                    </PriceButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={lists.quiet}>No prices yet.</p>
        )}
        <p className={lists.quiet}>
          {stats.charges.length === 1 ? "1 charge" : `${stats.charges.length} charges`} so far, worked out from the start date, how often it bills and these prices.
        </p>
      </details>
      <div className={lists.actions}>
        <PriceButton subscriptionId={s.id}>Add a price change</PriceButton>
        <SubscriptionButton subscription={s}>Edit or cancel</SubscriptionButton>
      </div>
    </Section>
  );
}

async function Subscriptions() {
  const [subs, books, today] = await Promise.all([readSubscriptions(), readShelf(), todayHere()]);
  if (!subs.length) return <Empty title="No reading subscriptions.">Keep track of a service like Kindle Unlimited: what it costs, when it renews, and which books you read with it.</Empty>;
  const sorted = [...subs].sort((a, b) => Number(Boolean(a.canceledOn)) - Number(Boolean(b.canceledOn)));
  return (
    <>
      {sorted.map((s) => (
        <One key={s.id} subscription={s} books={books} today={today} />
      ))}
      <p className={lists.quiet}>A book counts here when its reading is linked to the subscription. Choose it under Source when you edit a reading.</p>
    </>
  );
}

export default function SubscriptionsPage() {
  return (
    <PageContent>
      <ShelfHeader title="Subscriptions" lede="What your reading services cost and what you read with them." action={<NewSubscription />} />
      <Suspense fallback={<Loading books={2} />}>
        <Subscriptions />
      </Suspense>
    </PageContent>
  );
}
