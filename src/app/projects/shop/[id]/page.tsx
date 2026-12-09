import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { readReward } from "@/lib/projects/server";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { RewardForm } from "../RewardForm";
import { RewardImage } from "../RewardImage";
import styles from "../shop.module.css";

export const metadata: Metadata = { title: "Edit reward" };

async function Edit({ params }: { params: PageProps<"/projects/shop/[id]">["params"] }) {
  const { id } = await params;
  const { reward, tiers } = await readReward(id);
  if (!reward) notFound();
  return (
    <>
      <PageHeader eyebrow={`Whimsy Shop · ${reward.tierName}`} title={reward.title} />
      <div className={styles.editLayout}>
        <div className={styles.frame}>
          <RewardImage reward={reward} />
        </div>
        <RewardForm reward={reward} tiers={tiers} />
      </div>
    </>
  );
}

export default function EditRewardPage(props: PageProps<"/projects/shop/[id]">) {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <Link href="/projects/shop" className={styles.link}>
          ← Whimsy Shop
        </Link>
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Edit params={props.params} />
        </Suspense>
      </PageContent>
    </>
  );
}
