import type { Metadata } from "next";
import { Suspense } from "react";
import { listOpenReviewItems } from "@/lib/review/queue";
import { LauncherLink } from "@/ui/LauncherLink";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { RecordList } from "@/ui/RecordList";
import { SystemBar } from "@/ui/SystemBar";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Review imports" };

async function Queue() {
  const items = await listOpenReviewItems();
  if (!items.length) return <p className={styles.count}>Nothing waiting.</p>;
  return (
    <>
      <p className={styles.count}>{items.length} waiting</p>
      <RecordList
        label="Waiting for review"
        items={items.map((i) => ({
          key: i.id,
          title: i.subject,
          meta: [i.field, i.proposed ? `Suggested: ${i.proposed}` : null].filter(Boolean).join(" · "),
          detail: i.reason,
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
          <Suspense fallback={<p className={styles.count}>&nbsp;</p>}>
            <Queue />
          </Suspense>
          <Notice tag="Not built yet" title="Accept, edit or dismiss">
            For now this list is read-only. Resolving items arrives with enrichment (milestone 3).
          </Notice>
        </div>
      </PageContent>
    </>
  );
}
