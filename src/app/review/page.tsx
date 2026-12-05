import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listMissingCovers, listOpenReviewItems } from "@/lib/review/queue";
import { Eyebrow } from "@/ui/Eyebrow";
import { LauncherLink } from "@/ui/LauncherLink";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { RecordList } from "@/ui/RecordList";
import { SystemBar } from "@/ui/SystemBar";
import { ReviewCard } from "./ReviewCard";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Review imports" };

async function Queue() {
  const items = await listOpenReviewItems();
  if (!items.length) return <p className={styles.count}>Nothing waiting.</p>;
  return (
    <>
      <p className={styles.count}>{items.length} waiting</p>
      <ul className={styles.cards} aria-label="Waiting for review">
        {items.map((i) => (
          <ReviewCard key={i.id} entry={i} />
        ))}
      </ul>
    </>
  );
}

async function MissingCovers() {
  const missing = await listMissingCovers();
  if (!missing.length) return <p className={styles.count}>Every pattern has a cover, or was left without one on purpose.</p>;
  return (
    <>
      <p className={styles.count}>
        {missing.length} without a cover. Open one to paste an image link or upload a file.
      </p>
      <RecordList
        label="Patterns without a cover"
        items={missing.map((m) => ({
          key: m.id,
          title: (
            <Link href={`/patterns/${m.id}`} className={styles.link}>
              {m.name}
            </Link>
          ),
          meta: [m.designer, m.reason].filter(Boolean).join(" · "),
        }))}
      />
    </>
  );
}

export default function ReviewPage() {
  return (
    <>
      <SystemBar context={"SYSTEM  /  REVIEW"} end={<LauncherLink />} />
      <PageContent>
        <PageHeader eyebrow="02 / System" title="Review imports." />
        <div className={styles.body}>
          <section className={styles.section} aria-labelledby="queue-heading">
            <Eyebrow as="h2" tone="action">
              <span id="queue-heading">Questions</span>
            </Eyebrow>
            <Suspense fallback={<p className={styles.count}>&nbsp;</p>}>
              <Queue />
            </Suspense>
          </section>
          <section className={styles.section} aria-labelledby="covers-heading">
            <Eyebrow as="h2" tone="action">
              <span id="covers-heading">No cover found</span>
            </Eyebrow>
            <Suspense fallback={<p className={styles.count}>&nbsp;</p>}>
              <MissingCovers />
            </Suspense>
          </section>
        </div>
      </PageContent>
    </>
  );
}
