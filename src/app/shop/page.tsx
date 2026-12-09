import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { readShop } from "@/lib/projects/server";
import type { LedgerEntry } from "@/lib/projects/xp";
import { Celebrations } from "@/ui/Celebration";
import { Eyebrow } from "@/ui/Eyebrow";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { ClaimedCard } from "./RewardCard";
import { RewardForm } from "./RewardForm";
import { Shelf } from "./Shelf";
import styles from "./shop.module.css";

export const metadata: Metadata = { title: "Whimsy Shop" };

const KIND: Record<LedgerEntry["kind"], string> = {
  project: "Project finished",
  window: "Window bonus",
  redemption: "Treat redeemed",
  refund: "Redemption undone",
  correction: "Correction",
};

function Ledger({ entries }: { entries: LedgerEntry[] }) {
  if (!entries.length) return <p className={styles.muted}>Nothing yet. XP appears here as you finish committed projects.</p>;
  return (
    <ol className={styles.ledger}>
      {entries.map((e) => (
        <li key={e.id} className={styles.ledgerRow}>
          <span>
            <span className={styles.ledgerLabel}>{e.label}</span>
            <span className={styles.muted}>
              {KIND[e.kind]} · {new Date(e.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
            </span>
          </span>
          <span className={e.amount > 0 ? styles.plus : styles.minus}>
            {e.amount > 0 ? "+" : "−"}
            {Math.abs(e.amount)} XP
          </span>
        </li>
      ))}
    </ol>
  );
}

async function Shop() {
  const { balance, available, redeemed, ledger, tiers } = await readShop();
  return (
    <>
      <section className={styles.purse} aria-label="Your XP">
        <span className={styles.purseCoin} aria-hidden="true">
          ✦
        </span>
        <span>
          <span className={styles.purseAmount}>{balance} XP</span>
          <span className={styles.purseLabel}>to spend on treats</span>
        </span>
      </section>
      <p className={styles.muted}>
        XP comes from finishing the projects in your commitment windows in{" "}
        <Link href="/projects" className={styles.link}>
          Project Studio
        </Link>
        .
      </p>

      <section className={styles.section} aria-labelledby="shelf">
        <Eyebrow as="h2" tone="muted" id="shelf">
          On the shelf ({available.length})
        </Eyebrow>
        <Shelf rewards={available} tiers={tiers} balance={balance} />
      </section>

      <details className={styles.drawer} open={!available.length && !redeemed.length}>
        <summary>Add a reward</summary>
        <RewardForm tiers={tiers} />
        <p className={styles.muted}>
          The tier sets the price. Tier names and prices are in{" "}
          <Link href="/settings/reward-tiers" className={styles.link}>
            Settings
          </Link>
          .
        </p>
      </details>

      {redeemed.length ? (
        <section className={styles.section} aria-labelledby="claimed">
          <Eyebrow as="h2" tone="muted" id="claimed">
            Treats you’ve claimed ({redeemed.length})
          </Eyebrow>
          <ul className={styles.claimedList}>
            {redeemed.map((r) => (
              <ClaimedCard key={r.id} reward={r} />
            ))}
          </ul>
        </section>
      ) : null}

      <details className={styles.drawer}>
        <summary>XP history</summary>
        <Ledger entries={ledger} />
      </details>
    </>
  );
}

export default function WhimsyShopPage() {
  return (
    <>
      <SystemBar />
      <Celebrations />
      <PageContent className={styles.page}>
        <PageHeader eyebrow="Treats, earned" title="Whimsy Shop." />
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Shop />
        </Suspense>
      </PageContent>
    </>
  );
}
