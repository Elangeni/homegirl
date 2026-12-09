import type { TierKey } from "@/lib/projects/xp";
import styles from "./tiers.module.css";

/** Each tier's mark. The key, not the (editable) name, picks the look. */
export const TIER_GLYPH: Record<TierKey, string> = {
  little: "✿",
  lovely: "♡",
  special: "✦",
  luxury: "❖",
  grand: "♛",
};

/** The class that gives an element its tier's colors, with data-tier set alongside. */
export const tierClass = styles.tier;

export function TierBadge({ tierKey, name, cost }: { tierKey: TierKey; name: string; cost?: number }) {
  return (
    <span className={`${styles.tier} ${styles.badge}`} data-tier={tierKey}>
      <span className={styles.glyph} aria-hidden="true">
        {TIER_GLYPH[tierKey]}
      </span>
      {name}
      {cost !== undefined ? <span className={styles.cost}> · {cost} XP</span> : null}
    </span>
  );
}
