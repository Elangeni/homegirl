/** What a reading subscription has cost, worked out charge by charge from its price history. */
import type { Subscription } from "./data";
import type { ShelfBook } from "./model";

/** Same day of the month n months later, or the month's last day when there isn't one. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate()))).toISOString().slice(0, 10);
}

export type Charge = { on: string; amount: number | null; promotional: boolean };

/**
 * Every charge up to a day. Each one uses the price in effect that day and pays for that
 * price's own number of months (a promotion can cover three months for one charge).
 * Cancelling on a renewal day means that day isn't charged.
 */
export function chargesUntil(sub: Subscription, until: string): Charge[] {
  const charges: Charge[] = [];
  let offset = 0;
  for (let i = 0; i < 2000; i++) {
    const on = addMonths(sub.startedOn, offset);
    if (on > until || (sub.canceledOn && on >= sub.canceledOn && offset > 0)) break;
    const price = sub.prices.filter((p) => p.startsOn <= on).at(-1) ?? null;
    charges.push({ on, amount: price?.amount ?? null, promotional: price?.promotional ?? false });
    offset += price?.coversMonths ?? sub.billingMonths;
  }
  return charges;
}

/** The next renewal on or after today, or null once cancelled. A date set by hand is kept and rolled forward. */
export function nextRenewal(sub: Subscription, today: string): string | null {
  if (sub.canceledOn) return null;
  if (sub.renewsOn) {
    for (let n = 0; n < 2000; n++) {
      const on = addMonths(sub.renewsOn, n * sub.billingMonths);
      if (on >= today) return on;
    }
  }
  if (sub.startedOn >= today) return sub.startedOn;
  const last = chargesUntil(sub, today).at(-1)!;
  if (last.on === today) return today;
  const price = sub.prices.filter((p) => p.startsOn <= last.on).at(-1);
  const months = monthsFrom(sub.startedOn, last.on) + (price?.coversMonths ?? sub.billingMonths);
  return addMonths(sub.startedOn, months);
}
const monthsFrom = (a: string, b: string) =>
  (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

export type SubscriptionStats = {
  charges: Charge[];
  spent: number;
  /** Charges with no price recorded for their date, so left out of the total. */
  unpriced: number;
  finished: number;
  abandoned: number;
  /** Null when nothing has been finished or some charges have no price. */
  costPerFinished: number | null;
  currentPrice: number | null;
  renewsOn: string | null;
  active: boolean;
};

export function subscriptionStats(sub: Subscription, books: Pick<ShelfBook, "readings">[], today: string): SubscriptionStats {
  const charges = chargesUntil(sub, today);
  // Added in cents so totals don't drift.
  const spent = charges.reduce((sum, c) => sum + Math.round((c.amount ?? 0) * 100), 0) / 100;
  const unpriced = charges.filter((c) => c.amount === null).length;
  const readings = books.flatMap((b) => b.readings).filter((r) => r.subscriptionId === sub.id);
  const finished = readings.filter((r) => r.status === "finished").length;
  return {
    charges,
    spent,
    unpriced,
    finished,
    abandoned: readings.filter((r) => r.status === "dnf").length,
    costPerFinished: finished && !unpriced ? spent / finished : null,
    currentPrice: sub.prices.filter((p) => p.startsOn <= today).at(-1)?.amount ?? null,
    renewsOn: nextRenewal(sub, today),
    active: !sub.canceledOn || sub.canceledOn > today,
  };
}

export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
