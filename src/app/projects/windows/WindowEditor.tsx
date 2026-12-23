"use client";

import { useId, useOptimistic, useState, useTransition } from "react";
import type { Commitment, CommitmentWindow } from "@/lib/projects/commitments";
import { canUsePatterns, STATUSES } from "@/lib/projects/model";
import { moveItem } from "@/lib/projects/xp";
import { Button } from "@/ui/Button";
import { celebrate } from "@/ui/Celebration";
import { Eyebrow } from "@/ui/Eyebrow";
import { addToOpenWindow, changeCommitmentXp, moveToBacklog, reorderProjects, swapProject, wrapUpWindow, type FormState } from "../actions";
import { ProjectPatterns } from "../ProjectPatterns";
import type { PickableProject } from "./ProjectPicker";
import { Problem } from "./WindowDetails";
import styles from "./windows.module.css";

const STATUS = Object.fromEntries(STATUSES.map((s) => [s.value, s.label]));
/** Past this many projects, a list gets a search box. */
const SEARCH_FROM = 8;

/** Backlog projects, each with one button that acts on it straight away. */
function BacklogList({
  projects,
  action,
  describe,
  disabled,
  onChoose,
}: {
  projects: PickableProject[];
  action: string;
  describe: (name: string) => string;
  disabled: boolean;
  onChoose: (project: PickableProject) => void;
}) {
  const [q, setQ] = useState("");
  const searchId = useId();
  if (!projects.length) return <p className={styles.muted}>Your backlog is empty. Add a project in the Studio first.</p>;
  const term = q.trim().toLowerCase();
  const shown = term ? projects.filter((p) => `${p.name} ${p.meta}`.toLowerCase().includes(term)) : projects;
  return (
    <>
      {projects.length >= SEARCH_FROM ? (
        <>
          <label htmlFor={searchId} className="visually-hidden">
            Search your backlog
          </label>
          <input
            id={searchId}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search your backlog"
            className={styles.input}
          />
        </>
      ) : null}
      <ul className={styles.commitments}>
        {shown.map((p) => (
          <li key={p.id} className={styles.backlogRow}>
            <span className={styles.commitmentText}>
              <span className={styles.commitmentName}>{p.name}</span>
              <span className={styles.muted}>{p.meta}</span>
            </span>
            <Button variant="quiet" disabled={disabled} aria-label={describe(p.name)} onClick={() => onChoose(p)}>
              {action}
            </Button>
          </li>
        ))}
      </ul>
      {shown.length ? null : <p className={styles.muted}>Nothing in your backlog matches.</p>}
    </>
  );
}

/** What a project is worth, changeable until it's earned. Saves when you leave the field. */
function XpField({ commitment, onSave }: { commitment: Commitment; onSave: (xp: string) => void }) {
  return (
    <label className={styles.xpSelect}>
      <span className="visually-hidden">XP for {commitment.project.name}</span>
      <input
        key={commitment.xp}
        type="number"
        inputMode="numeric"
        min={1}
        max={100000}
        defaultValue={commitment.xp}
        onBlur={(e) => {
          if (e.target.value !== String(commitment.xp)) onSave(e.target.value);
        }}
        className={`${styles.input} ${styles.xpNumber}`}
      />
      XP
    </label>
  );
}

/**
 * The open window's projects and the backlog on one screen. Every change is a tap and is
 * saved at once: move up or down, swap in place, send back to the backlog, or add.
 */
export function WindowEditor({ window: w, backlog }: { window: CommitmentWindow; backlog: PickableProject[] }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({ status: "idle" });
  const [swapping, setSwapping] = useState<string | null>(null);
  const [items, setItems] = useOptimistic(w.commitments);

  function run(work: () => Promise<FormState>, note?: string) {
    start(async () => {
      let result: FormState;
      try {
        result = await work();
      } catch {
        result = { status: "error", message: "That didn’t go through. Check your connection and try again." };
      }
      if (result.status === "saved") {
        setSwapping(null);
        if (result.celebrate) celebrate(result.celebrate);
      }
      setState(result.status === "saved" ? { ...result, note } : result);
    });
  }

  function move(index: number, step: number) {
    const next = moveItem(items, index, step);
    const { id, project } = items[index];
    const place = next.findIndex((c) => c.id === id);
    run(
      () => {
        setItems(next);
        return reorderProjects(w.id, next.map((c) => c.id));
      },
      `“${project.name}” is now ${place + 1} of ${next.length}.`,
    );
  }

  const allDone = w.summary.total > 0 && w.summary.remaining === 0;
  return (
    <>
      <div aria-live="polite" className={styles.message}>
        <Problem state={state} />
      </div>
      {allDone ? (
        <section className={styles.wrapUp}>
          <p>Everything in this window is finished. Wrap it up, or add another project below to keep going.</p>
          <Button disabled={pending} onClick={() => run(() => wrapUpWindow(w.id))}>
            {w.summary.bonus ? `Finish window · collect ${w.summary.bonus} XP` : "Finish window"}
          </Button>
        </section>
      ) : null}

      <section className={styles.form} aria-labelledby="in-window">
        <Eyebrow as="h2" tone="muted" id="in-window">
          In this window ({items.length})
        </Eyebrow>
        {items.length ? (
          <ol className={styles.commitments}>
            {items.map((c, i) => (
              <li key={c.id} className={styles.editRow}>
                <span className={styles.arrows}>
                  <button
                    type="button"
                    className={styles.arrow}
                    aria-label={`Move ${c.project.name} up`}
                    aria-disabled={i === 0 || pending}
                    onClick={() => i > 0 && !pending && move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={styles.arrow}
                    aria-label={`Move ${c.project.name} down`}
                    aria-disabled={i === items.length - 1 || pending}
                    onClick={() => i < items.length - 1 && !pending && move(i, 1)}
                  >
                    ↓
                  </button>
                </span>
                <div className={styles.commitmentText}>
                  <span className={styles.commitmentName}>{c.project.name}</span>
                  <span className={styles.muted}>
                    {STATUS[c.project.status]}
                    {c.project.archived ? " · Archived" : ""}
                  </span>
                  {canUsePatterns(c.project.craft) || c.project.patterns.length ? (
                    <ProjectPatterns compact project={c.project} patterns={c.project.patterns} />
                  ) : null}
                </div>
                {c.earned ? (
                  <span className={styles.done}>✦ {c.xp} XP earned</span>
                ) : (
                  <span className={styles.rowActions}>
                    <XpField commitment={c} onSave={(xp) => run(() => changeCommitmentXp(c.id, xp), `“${c.project.name}” is worth ${xp} XP.`)} />
                    <Button
                      variant="quiet"
                      disabled={pending}
                      aria-expanded={swapping === c.id}
                      aria-label={`Swap ${c.project.name} for another project`}
                      onClick={() => setSwapping(swapping === c.id ? null : c.id)}
                    >
                      {swapping === c.id ? "Cancel" : "Swap"}
                    </Button>
                    <Button
                      variant="quiet"
                      disabled={pending}
                      aria-label={`Move ${c.project.name} to backlog`}
                      onClick={() => run(() => moveToBacklog(c.id), `“${c.project.name}” is back in your backlog.`)}
                    >
                      To backlog
                    </Button>
                  </span>
                )}
                {swapping === c.id ? (
                  <div className={styles.swap} role="group" aria-label={`Swap ${c.project.name} for`}>
                    <p className={styles.swapTitle}>Swap “{c.project.name}” for…</p>
                    <BacklogList
                      projects={backlog}
                      action="Swap in"
                      describe={(name) => `Swap in ${name}`}
                      disabled={pending}
                      onChoose={(p) => run(() => swapProject(c.id, p.id), `“${p.name}” is in; “${c.project.name}” is back in your backlog.`)}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.muted}>Nothing here yet. Add a project from your backlog below.</p>
        )}
      </section>

      <section className={styles.form} aria-labelledby="add-from-backlog">
        <Eyebrow as="h2" tone="muted" id="add-from-backlog">
          Add from your backlog ({backlog.length})
        </Eyebrow>
        <BacklogList
          projects={backlog}
          action="Add"
          describe={(name) => `Add ${name} to this window`}
          disabled={pending}
          onChoose={(p) => run(() => addToOpenWindow(w.id, p.id), `“${p.name}” is in this window.`)}
        />
      </section>
    </>
  );
}
