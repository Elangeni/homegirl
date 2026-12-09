import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { CommitmentWindow } from "@/lib/projects/commitments";
import type { Project } from "@/lib/projects/data";
import { PROJECT_CRAFTS } from "@/lib/projects/model";
import { readStudio } from "@/lib/projects/server";
import { Eyebrow } from "@/ui/Eyebrow";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { Celebrations } from "@/ui/Celebration";
import { SystemBar } from "@/ui/SystemBar";
import { QuickAdd } from "./QuickAdd";
import { StatusSelect } from "./StatusSelect";
import { WindowPanel } from "./windows/WindowPanel";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Project Studio" };

const CRAFT = Object.fromEntries(PROJECT_CRAFTS.map((c) => [c.value, c.label]));

function commitmentNote(p: Project, windows: CommitmentWindow[]): string | null {
  if (!p.commitment) return null;
  const w = windows.find((x) => x.id === p.commitment!.windowId);
  return `${w?.title ?? "Committed"} · ${p.commitment.xp} XP${p.commitment.earned ? " earned" : ""}`;
}

function Group({ label, projects, windows, collapsed }: { label: string; projects: Project[]; windows: CommitmentWindow[]; collapsed?: boolean }) {
  if (!projects.length) return null;
  const list = (
    <ul className={styles.projects}>
      {projects.map((p) => (
        <li key={p.id} className={styles.project}>
          <div className={styles.projectText}>
            <Link href={`/projects/${p.id}`} className={styles.projectName}>
              {p.name}
            </Link>
            <span className={styles.projectMeta}>
              {[CRAFT[p.craft], p.patternName, commitmentNote(p, windows)].filter(Boolean).join(" · ")}
            </span>
          </div>
          <StatusSelect projectId={p.id} status={p.status} name={p.name} />
        </li>
      ))}
    </ul>
  );
  return (
    <section className={styles.group}>
      {collapsed ? (
        <details>
          <summary className={styles.groupSummary}>
            {label} ({projects.length})
          </summary>
          {list}
        </details>
      ) : (
        <>
          <Eyebrow as="h2" tone="muted">
            {label} ({projects.length})
          </Eyebrow>
          {list}
        </>
      )}
    </section>
  );
}

async function Studio() {
  const { projects, windows, balance, archivedCount } = await readStudio();
  const open = windows.filter((w) => !w.completedAt);
  const past = windows.length - open.length;
  const by = (status: string) => projects.filter((p) => p.status === status);
  return (
    <>
      <Link href="/projects/shop" className={styles.balance} aria-label={`${balance} XP. Visit the Whimsy Shop`}>
        <span className={styles.balanceCoin}>{balance} XP</span>
        <span className={styles.balanceLabel}>Whimsy Shop →</span>
      </Link>
      {open.map((w) => (
        <WindowPanel key={w.id} window={w} />
      ))}
      {!open.length ? (
        <Notice title={windows.length ? "Ready for your next window?" : "No commitment window yet"}>
          <Link href="/projects/windows/new" className={styles.link}>
            Start a commitment window
          </Link>{" "}
          with the projects you want to finish next. Each one earns XP when it’s done.
        </Notice>
      ) : null}
      <QuickAdd />
      {projects.length ? (
        <div className={styles.groups}>
          <Group label="In progress" projects={by("in_progress")} windows={windows} />
          <Group label="Planned" projects={by("planned")} windows={windows} />
          <Group label="Paused" projects={by("paused")} windows={windows} />
          <Group label="Completed" projects={by("completed")} windows={windows} collapsed />
        </div>
      ) : (
        <p className={styles.muted}>No projects yet. Add one above.</p>
      )}
      <p className={styles.footer}>
        {[
          archivedCount ? (
            <Link key="a" href="/projects/archived" className={styles.link}>
              {archivedCount} archived
            </Link>
          ) : null,
          past ? (
            <Link key="w" href="/projects/windows" className={styles.link}>
              {past} finished {past === 1 ? "window" : "windows"}
            </Link>
          ) : null,
        ]
          .filter(Boolean)
          .flatMap((el, i) => (i ? [" · ", el] : [el]))}
      </p>
    </>
  );
}

export default function ProjectStudioPage() {
  return (
    <>
      <SystemBar />
      <Celebrations />
      <PageContent className={styles.page}>
        <PageHeader eyebrow="Project Studio" title="What you’re making." />
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Studio />
        </Suspense>
      </PageContent>
    </>
  );
}
