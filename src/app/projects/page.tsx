import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { CommitmentWindow } from "@/lib/projects/commitments";
import type { Project } from "@/lib/projects/data";
import { canUsePatterns, PROJECT_CRAFTS, type ProjectStatus } from "@/lib/projects/model";
import { readStudio } from "@/lib/projects/server";
import { Eyebrow } from "@/ui/Eyebrow";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { Celebrations } from "@/ui/Celebration";
import { SystemBar } from "@/ui/SystemBar";
import { PatternAsks } from "./PatternAsk";
import { ProjectPatterns } from "./ProjectPatterns";
import { QuickAdd } from "./QuickAdd";
import { StatusSelect } from "./StatusSelect";
import { WindowPanel } from "./windows/WindowPanel";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Project Studio" };

const CRAFT = Object.fromEntries(PROJECT_CRAFTS.map((c) => [c.value, c.label]));

function ProjectRow({ id, name, meta, status, children }: { id: string; name: string; meta: string; status: ProjectStatus | null; children?: ReactNode }) {
  return (
    <li className={styles.project}>
      <div className={styles.projectText}>
        <Link href={`/projects/${id}`} className={styles.projectName}>
          {name}
        </Link>
        <span className={styles.projectMeta}>{meta}</span>
        {children}
      </div>
      {status ? <StatusSelect projectId={id} status={status} name={name} /> : null}
    </li>
  );
}

/** The projects in an open window, inside its panel. */
function WindowProjects({ window: w }: { window: CommitmentWindow }) {
  return (
    <ul className={styles.projects}>
      {w.commitments.map(({ id, xp, earned, project: p }) => (
        <ProjectRow
          key={id}
          id={p.id}
          name={p.name}
          meta={[CRAFT[p.craft], `${xp} XP${earned ? " earned" : ""}`, p.archived ? "Archived" : null].filter(Boolean).join(" · ")}
          status={p.archived ? null : p.status}
        >
          {canUsePatterns(p.craft) || p.patterns.length ? <ProjectPatterns compact project={p} patterns={p.patterns} /> : null}
        </ProjectRow>
      ))}
    </ul>
  );
}

function Group({ label, projects }: { label: string; projects: Project[] }) {
  if (!projects.length) return null;
  return (
    <section className={styles.group}>
      <Eyebrow as="h3" tone="muted">
        {label} ({projects.length})
      </Eyebrow>
      <ProjectRows projects={projects} />
    </section>
  );
}

function ProjectRows({ projects }: { projects: Project[] }) {
  return (
    <ul className={styles.projects}>
      {projects.map((p) => (
        <ProjectRow
          key={p.id}
          id={p.id}
          name={p.name}
          meta={[CRAFT[p.craft], ...p.patterns.map((x) => x.name), p.commitment?.windowName, p.commitment?.earned ? `${p.commitment.xp} XP earned` : null]
            .filter(Boolean)
            .join(" · ")}
          status={p.status}
        />
      ))}
    </ul>
  );
}

async function Studio() {
  const { projects, windows, balance, archivedCount } = await readStudio();
  const open = windows.filter((w) => !w.completedAt);
  const past = windows.length - open.length;
  // A project shows once: in its open window, in the backlog, or under Completed.
  const elsewhere = projects.filter((p) => !open.some((w) => w.id === p.commitment?.windowId));
  const by = (status: ProjectStatus) => elsewhere.filter((p) => p.status === status);
  const completed = by("completed");
  const backlogCount = elsewhere.length - completed.length;
  return (
    <>
      <Link href="/shop" className={styles.balance} aria-label={`${balance} XP. Visit the Whimsy Shop`}>
        <span className={styles.balanceCoin}>{balance} XP</span>
        <span className={styles.balanceLabel}>Whimsy Shop →</span>
      </Link>
      {open.map((w) => (
        <WindowPanel key={w.id} window={w}>
          <WindowProjects window={w} />
        </WindowPanel>
      ))}
      {!open.length ? (
        <Notice title={windows.length ? "Ready for your next window?" : "No project window yet"}>
          <Link href="/projects/windows/new" className={styles.link}>
            Start a window
          </Link>{" "}
          with the projects you want to finish next. Each one earns XP when it’s done.
        </Notice>
      ) : null}
      <section className={styles.backlog} aria-labelledby="backlog">
        <div>
          <h2 id="backlog" className={styles.sectionTitle}>
            Backlog
          </h2>
          <p className={styles.muted}>Everything you’d like to make that isn’t in your window.</p>
        </div>
        <QuickAdd />
        {backlogCount ? (
          <div className={styles.groups}>
            <Group label="In progress" projects={by("in_progress")} />
            <Group label="Planned" projects={by("planned")} />
            <Group label="Paused" projects={by("paused")} />
          </div>
        ) : (
          <p className={styles.muted}>Nothing waiting. Add a project above.</p>
        )}
      </section>
      {completed.length ? (
        <details>
          <summary className={styles.groupSummary}>Completed ({completed.length})</summary>
          <ProjectRows projects={completed} />
        </details>
      ) : null}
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
      <PatternAsks />
    </>
  );
}
