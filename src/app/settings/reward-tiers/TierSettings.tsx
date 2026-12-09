"use client";

import { useActionState } from "react";
import { saveTiers, type ShopState } from "@/app/projects/shop/actions";
import { TIER_GLYPH, tierClass } from "@/app/projects/shop/TierBadge";
import type { Tier } from "@/lib/projects/rewards";
import { Button } from "@/ui/Button";
import styles from "./tiers.module.css";

/** Every tier on one form: its name and default cost. */
export function TierSettings({ tiers }: { tiers: Tier[] }) {
  const [state, action, pending] = useActionState<ShopState, FormData>(saveTiers, { status: "idle" });
  return (
    <form action={action} className={styles.form}>
      <ul className={styles.list}>
        {tiers.map((t) => (
          <li key={t.id} className={styles.row}>
            <input type="hidden" name="tier" value={t.id} />
            <span className={`${tierClass} ${styles.swatch}`} data-tier={t.key} aria-hidden="true">
              {TIER_GLYPH[t.key]}
            </span>
            <label className={styles.field}>
              <span className="visually-hidden">Name of the {t.name} tier</span>
              <input name={`name:${t.id}`} defaultValue={t.name} required maxLength={60} className={styles.input} />
            </label>
            <label className={styles.cost}>
              <span className="visually-hidden">Cost of the {t.name} tier in XP</span>
              <input
                name={`cost:${t.id}`}
                type="number"
                inputMode="numeric"
                min={1}
                max={1000000}
                step={1}
                defaultValue={t.xpCost}
                required
                className={styles.input}
              />
              XP
            </label>
          </li>
        ))}
      </ul>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save tiers"}
        </Button>
      </div>
      {state.status === "error" ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : state.status === "saved" ? (
        <p className={styles.note} role="status">
          {state.note}
        </p>
      ) : null}
    </form>
  );
}
