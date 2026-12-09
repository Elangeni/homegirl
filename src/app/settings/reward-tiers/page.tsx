import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { readTiers } from "@/lib/projects/server";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { TierSettings } from "./TierSettings";
import styles from "./tiers.module.css";

export const metadata: Metadata = { title: "Reward tiers" };

async function Tiers() {
  return <TierSettings tiers={await readTiers()} />;
}

export default function RewardTiersPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <Link href="/settings" className={styles.link}>
          ← Settings
        </Link>
        <PageHeader eyebrow="Settings · Whimsy Shop" title="Reward tiers." />
        <p>
          Each reward in the shop belongs to a tier, and the tier sets its price. A new cost applies to rewards still on the
          shelf. Treats you’ve already redeemed keep the price you paid, and your XP history never changes.
        </p>
        <Suspense fallback={<p className={styles.note}>Loading…</p>}>
          <Tiers />
        </Suspense>
      </PageContent>
    </>
  );
}
