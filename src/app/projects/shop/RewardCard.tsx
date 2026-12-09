"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Reward } from "@/lib/projects/rewards";
import { affordability } from "@/lib/projects/xp";
import { celebrate } from "@/ui/Celebration";
import { redeem, undoRedeem, type ShopState } from "./actions";
import { RewardImage } from "./RewardImage";
import { TierBadge, tierClass } from "./TierBadge";
import styles from "./shop.module.css";

/** A reward on the shelf: its price, whether it's within reach, and Redeem. */
export function RewardCard({ reward, balance }: { reward: Reward; balance: number }) {
  const { affordable, short } = affordability(balance, reward.xpCost);
  const dialog = useRef<HTMLDialogElement>(null);
  // One id per confirmation, so a double-tap or retry spends once.
  const [redemptionId, setRedemptionId] = useState<string | null>(null);
  const [state, setState] = useState<ShopState>({ status: "idle" });
  const [pending, start] = useTransition();

  useEffect(() => {
    if (redemptionId) dialog.current?.showModal();
  }, [redemptionId]);

  const close = () => {
    dialog.current?.close();
    setRedemptionId(null);
  };

  return (
    <li className={`${tierClass} ${styles.card} ${affordable ? styles.affordable : styles.reaching}`} data-tier={reward.tierKey}>
      <div className={styles.frame}>
        <RewardImage reward={reward} />
        <span className={styles.price}>{reward.xpCost} XP</span>
      </div>
      <div className={styles.cardBody}>
        <TierBadge tierKey={reward.tierKey} name={reward.tierName} />
        <h3 className={styles.cardTitle}>{reward.title}</h3>
        <p className={styles.reach}>{affordable ? "✓ Within reach" : `${short} XP to go`}</p>
        <div className={styles.cardActions}>
          <button
            type="button"
            className={styles.redeem}
            disabled={!affordable || pending}
            onClick={() => {
              setState({ status: "idle" });
              setRedemptionId(crypto.randomUUID());
            }}
          >
            Redeem
          </button>
          <Link href={`/projects/shop/${reward.id}`} className={styles.quietLink}>
            Edit
          </Link>
        </div>
        {state.status === "error" ? (
          <p className={styles.error} role="alert">
            {state.message}
          </p>
        ) : null}
      </div>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby={`confirm-${reward.id}`} onClose={() => setRedemptionId(null)}>
        <p className={styles.dialogKicker}>Treat yourself?</p>
        <h2 id={`confirm-${reward.id}`} className={styles.dialogTitle}>
          {reward.title}
        </h2>
        <p>
          Spend <strong>{reward.xpCost} XP</strong>. You’ll have {balance - reward.xpCost} XP left. No money changes hands here;
          buying it for real is up to you.
        </p>
        <div className={styles.cardActions}>
          <button
            type="button"
            className={styles.redeem}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await redeem(redemptionId!, reward.id);
                close();
                setState(result);
                if (result.status === "saved") celebrate({ kind: "treat", title: reward.title, linkUrl: reward.linkUrl });
              })
            }
          >
            {pending ? "Redeeming…" : `Spend ${reward.xpCost} XP`}
          </button>
          <button type="button" className={styles.quietButton} onClick={close} disabled={pending}>
            Not yet
          </button>
        </div>
      </dialog>
    </li>
  );
}

/** A redeemed treat: the product link, and Undo for a mistaken redemption. */
export function ClaimedCard({ reward }: { reward: Reward }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<ShopState>({ status: "idle" });
  const when = new Date(reward.redemption!.redeemedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return (
    <li className={styles.claimed}>
      <div className={styles.claimedImage}>
        <RewardImage reward={reward} />
      </div>
      <div className={styles.claimedText}>
        <p className={styles.cardTitle}>{reward.title}</p>
        <p className={styles.muted}>
          {reward.tierName} · {reward.redemption!.xpCost} XP · {when}
        </p>
        <div className={styles.cardActions}>
          {reward.linkUrl ? (
            <a href={reward.linkUrl} target="_blank" rel="noopener noreferrer" className={styles.quietLink}>
              Product page ↗
            </a>
          ) : null}
          <button
            type="button"
            className={styles.textButton}
            disabled={pending}
            onClick={() => {
              if (!window.confirm(`Undo “${reward.title}”? Its ${reward.redemption!.xpCost} XP comes back and it returns to the shop.`)) return;
              start(async () => setState(await undoRedeem(reward.redemption!.id)));
            }}
          >
            Undo
          </button>
        </div>
        {state.status === "error" ? (
          <p className={styles.error} role="alert">
            {state.message}
          </p>
        ) : null}
      </div>
    </li>
  );
}
