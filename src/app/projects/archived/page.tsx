import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { readArchived } from "@/lib/projects/server";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { RecordList } from "@/ui/RecordList";
import { SystemBar } from "@/ui/SystemBar";
import styles from "../page.module.css";

export const metadata: Metadata = { title: "Archived projects" };

async function Archived() {
  const projects = await readArchived();
  if (!projects.length) return <p className={styles.muted}>Nothing archived.</p>;
  return (
    <RecordList
      label="Archived projects"
      items={projects.map((p) => ({
        key: p.id,
        title: (
          <Link href={`/projects/${p.id}`} className={styles.link}>
            {p.name}
          </Link>
        ),
        meta: p.goals.length ? "Still counts toward its goal if it was completed" : null,
      }))}
    />
  );
}

export default function ArchivedPage() {
  return (
    <>
      <SystemBar current="projects" />
      <PageContent className={styles.page}>
        <Link href="/projects" className={styles.link}>
          ← All projects
        </Link>
        <PageHeader eyebrow="Project Studio" title="Archived." />
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Archived />
        </Suspense>
      </PageContent>
    </>
  );
}
