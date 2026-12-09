import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { readWindows } from "@/lib/projects/server";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { WindowPanel } from "./WindowPanel";
import styles from "./windows.module.css";

export const metadata: Metadata = { title: "Finished windows" };

async function Past() {
  const { windows } = await readWindows();
  const past = windows.filter((w) => w.completedAt);
  if (!past.length) return <p className={styles.muted}>No finished windows yet.</p>;
  return (
    <div className={styles.pastList}>
      {past.map((w) => (
        <WindowPanel key={w.id} window={w} />
      ))}
    </div>
  );
}

export default function PastWindowsPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <Link href="/projects" className={styles.link}>
          ← Project Studio
        </Link>
        <PageHeader eyebrow="Project Studio" title="Finished windows." />
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Past />
        </Suspense>
      </PageContent>
    </>
  );
}
