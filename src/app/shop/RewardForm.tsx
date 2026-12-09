"use client";

import { useActionState, useRef, useEffect } from "react";
import type { Reward, Tier } from "@/lib/projects/rewards";
import { Button } from "@/ui/Button";
import { addReward, removeReward, saveReward, type ShopState } from "./actions";
import styles from "./shop.module.css";
import { TIER_GLYPH, tierClass } from "./TierBadge";

/** Name, tier, an image (upload or link) and an optional product link. The tier sets the price. */
export function RewardForm({ reward, tiers }: { reward?: Reward; tiers: Tier[] }) {
  const [state, action, pending] = useActionState<ShopState, FormData>(reward ? saveReward.bind(null, reward.id) : addReward, {
    status: "idle",
  });
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "saved" && !reward) form.current?.reset();
  }, [state, reward]);
  return (
    <form ref={form} action={action} className={styles.form}>
      <label className={styles.field}>
        <span>Item name</span>
        <input name="title" required maxLength={200} defaultValue={reward?.title} placeholder="Wax seal kit" className={styles.input} />
      </label>
      <fieldset className={styles.tierPicker}>
        <legend>Reward tier</legend>
        {tiers.map((t, i) => (
          <label key={t.id} className={`${tierClass} ${styles.tierOption}`} data-tier={t.key}>
            <input
              type="radio"
              name="tierId"
              value={t.id}
              required
              defaultChecked={reward ? reward.tierId === t.id : i === 1}
            />
            <span className={styles.tierName}>
              <span aria-hidden="true">{TIER_GLYPH[t.key]} </span>
              {t.name}
            </span>
            <span className={styles.tierCost}>{t.xpCost} XP</span>
          </label>
        ))}
      </fieldset>
      <label className={styles.field}>
        <span>
          Product link <span className={styles.hint}>(optional)</span>
        </span>
        <input name="linkUrl" type="url" maxLength={2000} defaultValue={reward?.linkUrl ?? ""} placeholder="https://" className={styles.input} />
      </label>
      <div className={styles.row}>
        <label className={styles.field}>
          <span>
            Image link <span className={styles.hint}>(optional)</span>
          </span>
          <input name="imageUrl" type="url" maxLength={2000} defaultValue={reward?.imageUrl ?? ""} placeholder="https://" className={styles.input} />
        </label>
        <label className={styles.field}>
          <span>
            {reward?.imagePath ? "Replace uploaded image" : "Or upload one"} <span className={styles.hint}>(up to 4 MB)</span>
          </span>
          <input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" className={styles.file} />
        </label>
      </div>
      {reward?.imagePath ? (
        <label className={styles.check}>
          <input type="checkbox" name="removeImage" value="1" /> Remove the uploaded image
        </label>
      ) : null}
      <div className={styles.cardActions}>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : reward ? "Save" : "Add to the shop"}
        </Button>
        {reward ? (
          <Button
            variant="quiet"
            disabled={pending}
            onClick={async () => {
              if (!window.confirm(`Remove “${reward.title}” from the shop?`)) return;
              const result = await removeReward(reward.id);
              if (result?.status === "error") window.alert(result.message);
            }}
          >
            Remove from the shop
          </Button>
        ) : null}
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
