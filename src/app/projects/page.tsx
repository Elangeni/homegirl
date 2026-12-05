import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { Goal, Project } from "@/lib/projects/data";
import { PROJECT_CRAFTS, STATUSES } from "@/lib/projects/model";
import { readStudio } from "@/lib/projects/server";
import { Eyebrow } from "@/ui/Eyebrow";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { Celebrations } from "@/ui/Celebration";
import { SystemBar } from "@/ui/SystemBar";
import { CloseGoal } from "./CloseGoal";
import { QuickAdd } from "./QuickAdd";
import { StatusSelect } from "./StatusSelect";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Project Studio" };

const CRAFT = Object.fromEntries(PROJECT_CRAFTS.map((c) => [c.value, c.label]));
const STATUS = Object.fromEntries(STATUSES.map((s) => [s.value, s.label]));

function GoalPanel({ goal }: { goal: Goal }) {
  const { completed, required, remaining, reached, total } = goal.progress;
  return (
    <section className={`${styles.goal} ${reached ? styles.goalReached : ""}`} aria-labelledby={`goal-${goal.id}`}>
      <div className={styles.goalHead}>
        <h2 id={`goal-${goal.id}`} className={styles.goalName}>
          {goal.name}
        </h2>
        <p className={styles.goalCount}>
          <strong>{Math.min(completed, required)}</strong> of {required} done
          {reached ? null : <> · {remaining} to go</>}
        </p>
      </div>
      <div
        className={styles.meter}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={required}
        aria-valuenow={Math.min(completed, required)}
        aria-label={`${goal.name}: ${completed} of ${required} slots completed`}
      >
        {Array.from({ length: required }, (_, i) => (
          <span key={i} className={i < completed ? styles.cellDone : styles.cell} />
        ))}
      </div>
      {reached ? (
        <p className={styles.goalMessage}>Goal reached. You’ve finished enough of the backlog to buy fabric or yarn again.</p>
      ) : null}
      {goal.rules ? <p className={styles.goalRules}>{goal.rules}</p> : null}
      <details className={styles.slots}>
        <summary>The {total} projects in this goal</summary>
        <ol className={styles.slotList}>
          {goal.slots.map((slot) => {
            const done = slot.projects.some((p) => p.status === "completed");
            return (
              <li key={slot.id} className={done ? styles.slotDone : undefined}>
                {slot.projects.map((p, i) => (
                  <span key={p.id}>
                    {i ? <span className={styles.or}> or </span> : null}
                    <Link href={`/projects/${p.id}`} className={styles.link}>
                      {p.name}
                    </Link>{" "}
                    <span className={styles.slotStatus}>({STATUS[p.status]})</span>
                  </span>
                ))}
                {done ? <span className={styles.check}> · counts</span> : null}
              </li>
            );
          })}
        </ol>
        <CloseGoal goalId={goal.id} name={goal.name} />
      </details>
    </section>
  );
}

function Group({ label, projects, collapsed }: { label: string; projects: Project[]; collapsed?: boolean }) {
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
              {[CRAFT[p.craft], p.patternName, p.goals.length ? "Counts toward a goal" : null].filter(Boolean).join(" · ")}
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
  const { projects, goals, archivedCount } = await readStudio();
  const open = goals.filter((g) => !g.closedAt);
  const by = (status: string) => projects.filter((p) => p.status === status);
  return (
    <>
      {open.map((g) => (
        <GoalPanel key={g.id} goal={g} />
      ))}
      {!goals.length ? (
        <Notice title="No shopping goal yet">
          <Link href="/projects/goals/new" className={styles.link}>
            Set up a shopping goal
          </Link>{" "}
          from your current backlog to see how close you are.
        </Notice>
      ) : null}
      <QuickAdd />
      {projects.length ? (
        <div className={styles.groups}>
          <Group label="In progress" projects={by("in_progress")} />
          <Group label="Planned" projects={by("planned")} />
          <Group label="Paused" projects={by("paused")} />
          <Group label="Completed" projects={by("completed")} collapsed />
        </div>
      ) : (
        <p className={styles.muted}>No projects yet. Add one above.</p>
      )}
      <p className={styles.footer}>
        {archivedCount ? (
          <Link href="/projects/archived" className={styles.link}>
            {archivedCount} archived
          </Link>
        ) : null}
        {archivedCount && goals.length ? " · " : null}
        {goals.length ? (
          <Link href="/projects/goals/new" className={styles.link}>
            Start another shopping goal
          </Link>
        ) : null}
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
