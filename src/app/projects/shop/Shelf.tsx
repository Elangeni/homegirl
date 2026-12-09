"use client";

import { useState } from "react";
import type { Reward, Tier } from "@/lib/projects/rewards";
import { filterShelf, type ShelfFilter } from "@/lib/projects/xp";
import { RewardCard } from "./RewardCard";
import styles from "./shop.module.css";
import { TIER_GLYPH, tierClass } from "./TierBadge";

/** The storefront, filterable by tier and by what the balance covers. */
export function Shelf({ rewards, tiers, balance }: { rewards: Reward[]; tiers: Tier[]; balance: number }) {
  const [filter, setFilter] = useState<ShelfFilter>({ tier: "all", affordable: false });
  const shown = filterShelf(rewards, balance, filter);
  const present = tiers.filter((t) => rewards.some((r) => r.tierKey === t.key));
  return (
    <>
      {rewards.length ? (
        <div className={styles.filters} role="group" aria-label="Filter the shelf">
          <button type="button" className={styles.chip} aria-pressed={filter.tier === "all"} onClick={() => setFilter({ ...filter, tier: "all" })}>
            All tiers
          </button>
          {present.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`${tierClass} ${styles.chip}`}
              data-tier={t.key}
              aria-pressed={filter.tier === t.key}
              onClick={() => setFilter({ ...filter, tier: t.key })}
            >
              <span aria-hidden="true">{TIER_GLYPH[t.key]}</span>
              {t.name}
            </button>
          ))}
          <span className={styles.filterGap} />
          <button
            type="button"
            className={styles.chip}
            aria-pressed={filter.affordable}
            onClick={() => setFilter({ ...filter, affordable: !filter.affordable })}
          >
            ✓ Within reach
          </button>
        </div>
      ) : null}
      {shown.length ? (
        <ul className={styles.shelf}>
          {shown.map((r) => (
            <RewardCard key={r.id} reward={r} balance={balance} />
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>
          {rewards.length ? "Nothing on the shelf matches. Try another filter." : "The shelf is empty. Add a treat you’d love below."}
        </p>
      )}
    </>
  );
}
