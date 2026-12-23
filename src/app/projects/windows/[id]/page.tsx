import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { readWindows } from "@/lib/projects/server";
import { BackLink } from "@/ui/BackLink";
import { Celebrations } from "@/ui/Celebration";
import { Eyebrow } from "@/ui/Eyebrow";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { canUsePatterns } from "@/lib/projects/model";
import { PatternAsks } from "../../PatternAsk";
import { ProjectPatterns } from "../../ProjectPatterns";
import { StatusSelect } from "../../StatusSelect";
import { pickable } from "../pick";
import { WindowExtras, WindowName } from "../WindowDetails";
import { WindowEditor } from "../WindowEditor";
import { WindowPanel } from "../WindowPanel";
import styles from "../windows.module.css";

export const metadata: Metadata = { title: "Project window" };

async function Detail({ params }: { params: PageProps<"/projects/windows/[id]">["params"] }) {
  const { id } = await params;
  const { windows, uncommitted } = await readWindows();
  const w = windows.find((x) => x.id === id);
  if (!w) notFound();
  if (!w.completedAt) {
    return (
      <>
        <PageHeader eyebrow="Project Studio" title="Edit window." />
        <WindowName windowId={w.id} name={w.name} />
        <WindowPanel window={w} link={false} />
        <WindowEditor window={w} backlog={pickable(uncommitted.filter((p) => p.status !== "completed"))} />
        <details className={styles.finished}>
          <summary>Bonus and delete</summary>
          <WindowExtras windowId={w.id} bonus={w.bonusXp} />
        </details>
      </>
    );
  }
  return (
    <>
      <PageHeader eyebrow="Project Studio" title="Finished window." />
      <WindowPanel window={w} link={false} />
      <section>
        <Eyebrow as="h2" tone="muted">
          Projects ({w.commitments.length})
        </Eyebrow>
        <ul className={styles.commitments}>
          {w.commitments.map((c) => (
            <li key={c.id} className={styles.commitment}>
              <div className={styles.commitmentText}>
                <Link href={`/projects/${c.project.id}`} className={styles.commitmentName}>
                  {c.project.name}
                </Link>
                {c.project.archived ? <span className={styles.muted}>Archived</span> : null}
                {canUsePatterns(c.project.craft) || c.project.patterns.length ? (
                  <ProjectPatterns compact project={c.project} patterns={c.project.patterns} />
                ) : null}
              </div>
              <span className={styles.actions}>
                <span className={styles.done}>✦ {c.xp} XP earned</span>
                {!c.project.archived ? <StatusSelect projectId={c.project.id} status={c.project.status} name={c.project.name} /> : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <WindowName windowId={w.id} name={w.name} />
    </>
  );
}

export default function WindowPage(props: PageProps<"/projects/windows/[id]">) {
  return (
    <>
      <SystemBar />
      <Celebrations />
      <PageContent className={styles.page}>
        <BackLink href="/projects">Project Studio</BackLink>
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Detail params={props.params} />
        </Suspense>
      </PageContent>
      <PatternAsks />
    </>
  );
}
