import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { STATUSES } from "@/lib/projects/model";
import { readWindows } from "@/lib/projects/server";
import { Celebrations } from "@/ui/Celebration";
import { Eyebrow } from "@/ui/Eyebrow";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { StatusSelect } from "../../StatusSelect";
import { pickable } from "../pick";
import { AddMore, CommitmentControls, WindowSettings } from "../WindowControls";
import { WindowPanel } from "../WindowPanel";
import styles from "../windows.module.css";

export const metadata: Metadata = { title: "Commitment window" };

const STATUS = Object.fromEntries(STATUSES.map((s) => [s.value, s.label]));

async function Detail({ params }: { params: PageProps<"/projects/windows/[id]">["params"] }) {
  const { id } = await params;
  const { windows, uncommitted } = await readWindows();
  const w = windows.find((x) => x.id === id);
  if (!w) notFound();
  const open = !w.completedAt;
  return (
    <>
      <PageHeader eyebrow="Project Studio · Commitment window" title={w.title} />
      <WindowPanel window={w} compact={false} />
      <section>
        <Eyebrow as="h2" tone="muted">
          Commitments ({w.commitments.length})
        </Eyebrow>
        <ul className={styles.commitments}>
          {w.commitments.map((c) => (
            <li key={c.id} className={styles.commitment}>
              <span className={styles.commitmentText}>
                <Link href={`/projects/${c.project.id}`} className={styles.commitmentName}>
                  {c.project.name}
                </Link>
                <span className={styles.muted}>
                  {STATUS[c.project.status]}
                  {c.project.archived ? " · Archived" : ""}
                </span>
              </span>
              <span className={styles.actions}>
                <CommitmentControls commitment={c} editable={open} />
                {!c.project.archived ? <StatusSelect projectId={c.project.id} status={c.project.status} name={c.project.name} /> : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {open ? (
        <section className={styles.form}>
          <Eyebrow as="h2" tone="muted">
            Commit to more
          </Eyebrow>
          <AddMore windowId={w.id} projects={pickable(uncommitted)} />
        </section>
      ) : null}
      <details className={styles.finished}>
        <summary>Window name and bonus</summary>
        <WindowSettings windowId={w.id} name={w.name} bonus={w.bonusXp} complete={!open} />
      </details>
    </>
  );
}

export default function WindowPage(props: PageProps<"/projects/windows/[id]">) {
  return (
    <>
      <SystemBar />
      <Celebrations />
      <PageContent className={styles.page}>
        <Link href="/projects" className={styles.link}>
          ← Project Studio
        </Link>
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Detail params={props.params} />
        </Suspense>
      </PageContent>
    </>
  );
}
