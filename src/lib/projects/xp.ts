/**
 * Commitment windows, XP and the Whimsy Shop: the pure rules, testable without a
 * database. The database owns the ledger and every award (see the
 * commitments_xp_shop migration); these only describe and present it.
 *
 * XP rewards finishing what was committed to, never speed, frequency or hours. There
 * are no dates, streaks, levels or expiry.
 */

export const XP_SIZES = [
  { value: "small", label: "Small", xp: 10 },
  { value: "standard", label: "Standard", xp: 20 },
  { value: "complex", label: "Complex", xp: 40 },
] as const;

export const DEFAULT_COMMITMENT_XP = 20;
export const DEFAULT_BONUS_XP = 50;
export const MAX_XP = 100000;
export const MAX_REWARD_COST = 1000000;

export type XpKind = "project" | "window" | "redemption" | "refund" | "correction";

export type CommitmentState = { xp: number; fulfilled: boolean };

export type WindowSummary = {
  total: number;
  fulfilled: number;
  remaining: number;
  /** XP earned so far from this window's projects (and its bonus, once complete). */
  earned: number;
  /** XP still to come: unfinished projects plus the bonus, until the window completes. */
  available: number;
  bonus: number;
  complete: boolean;
};

export function windowSummary(commitments: CommitmentState[], bonus: number, completedAt: string | null): WindowSummary {
  const fulfilled = commitments.filter((c) => c.fulfilled);
  const complete = completedAt !== null;
  const fromProjects = fulfilled.reduce((sum, c) => sum + c.xp, 0);
  const pending = commitments.filter((c) => !c.fulfilled).reduce((sum, c) => sum + c.xp, 0);
  return {
    total: commitments.length,
    fulfilled: fulfilled.length,
    remaining: commitments.length - fulfilled.length,
    earned: fromProjects + (complete ? bonus : 0),
    available: pending + (complete ? 0 : bonus),
    bonus,
    complete,
  };
}

/** "3 of 9 projects completed": how far a window has come, in words. */
export function windowProgress(fulfilled: number, total: number): string {
  return total ? `${fulfilled} of ${total} ${total === 1 ? "project" : "projects"} completed` : "No projects yet";
}

/** Moves one item of a list by a step, staying within its ends. */
export function moveItem<T>(list: T[], index: number, step: number): T[] {
  const to = Math.min(list.length - 1, Math.max(0, index + step));
  const next = [...list];
  next.splice(to, 0, ...next.splice(index, 1));
  return next;
}

/** Reads an XP amount from a form: a whole number from 1 (or 0 when allowed) to the cap. */
export function parseXp(value: unknown, { allowZero = false, max = MAX_XP } = {}): number | null {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  if (n > max || n < (allowZero ? 0 : 1)) return null;
  return n;
}

/** A link the shop can open: http or https only, so nothing runs script. */
export function cleanUrl(value: unknown, { httpsOnly = false } = {}): string | null | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" && (httpsOnly || url.protocol !== "http:")) return undefined;
    if (text.length > 2000) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/** How a balance relates to a price, for the shop's labels. */
export function affordability(balance: number, cost: number): { affordable: boolean; short: number } {
  return { affordable: balance >= cost, short: Math.max(0, cost - balance) };
}

export type LedgerEntry = { id: string; kind: XpKind; amount: number; label: string; windowId: string | null; createdAt: string };

/**
 * A moment worth celebrating after a status change, from the ledger entries it wrote.
 * XP earned for a project gets a small toast; a window completing gets the bigger
 * moment. Reversals and spending celebrate nothing. Nothing is stored.
 */
export type XpMoment =
  | { kind: "xp"; amount: number; label: string; windowName: string | null; fulfilled: number; total: number }
  | { kind: "window"; windowName: string | null; bonus: number; earned: number; balance: number };

export function momentFor(
  entries: LedgerEntry[],
  windows: { id: string; name: string | null; summary: WindowSummary }[],
  balance: number,
): XpMoment | null {
  const byId = new Map(windows.map((w) => [w.id, w]));
  const bonus = entries.find((e) => e.kind === "window" && e.amount > 0);
  if (bonus) {
    const w = bonus.windowId ? byId.get(bonus.windowId) : undefined;
    return {
      kind: "window",
      windowName: w?.name ?? null,
      bonus: bonus.amount,
      earned: w?.summary.earned ?? bonus.amount,
      balance,
    };
  }
  const earned = entries.filter((e) => e.kind === "project" && e.amount > 0);
  if (!earned.length) return null;
  const w = earned[0].windowId ? byId.get(earned[0].windowId) : undefined;
  return {
    kind: "xp",
    amount: earned.reduce((sum, e) => sum + e.amount, 0),
    label: earned.length === 1 ? earned[0].label : `${earned.length} projects`,
    windowName: w?.name ?? null,
    fulfilled: w?.summary.fulfilled ?? 0,
    total: w?.summary.total ?? 0,
  };
}

/**
 * Reward tiers. The keys are fixed (they also choose each tier's look); names and costs
 * are the owner's to change in Settings. These are the starting values, matching the
 * reward_tiers migration.
 */
export type TierKey = "little" | "lovely" | "special" | "luxury" | "grand";

export const DEFAULT_TIERS: { key: TierKey; name: string; xpCost: number }[] = [
  { key: "little", name: "Little Indulgence", xpCost: 30 },
  { key: "lovely", name: "Lovely Treat", xpCost: 60 },
  { key: "special", name: "Special Treasure", xpCost: 100 },
  { key: "luxury", name: "Luxury Reward", xpCost: 200 },
  { key: "grand", name: "Grand Reward", xpCost: 400 },
];

export type ShelfFilter = { tier: TierKey | "all"; affordable: boolean };

/** The rewards a storefront filter shows. */
export function filterShelf<T extends { tierKey: TierKey; xpCost: number }>(items: T[], balance: number, filter: ShelfFilter): T[] {
  return items.filter((r) => (filter.tier === "all" || r.tierKey === filter.tier) && (!filter.affordable || balance >= r.xpCost));
}
