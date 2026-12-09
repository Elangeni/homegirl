"use client";

import { useState } from "react";
import { DEFAULT_COMMITMENT_XP, XP_SIZES } from "@/lib/projects/xp";
import styles from "./windows.module.css";

export type PickableProject = { id: string; name: string; meta: string; finished: boolean };

function XpChoice({ projectId, name, disabled }: { projectId: string; name: string; disabled: boolean }) {
  const [size, setSize] = useState<string>("standard");
  const preset = XP_SIZES.find((s) => s.value === size);
  return (
    <span className={styles.xpSelect}>
      <label htmlFor={`size-${projectId}`} className="visually-hidden">
        Size of {name}
      </label>
      <select id={`size-${projectId}`} value={size} disabled={disabled} onChange={(e) => setSize(e.target.value)} className={styles.input}>
        {XP_SIZES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label} · {s.xp} XP
          </option>
        ))}
        <option value="custom">Custom…</option>
      </select>
      {preset ? (
        <input type="hidden" name={`xp:${projectId}`} value={preset.xp} />
      ) : (
        <>
          <label htmlFor={`xp-${projectId}`} className="visually-hidden">
            XP for {name}
          </label>
          <input
            id={`xp-${projectId}`}
            name={`xp:${projectId}`}
            type="number"
            inputMode="numeric"
            min={1}
            max={100000}
            step={1}
            required
            disabled={disabled}
            defaultValue={DEFAULT_COMMITMENT_XP}
            className={`${styles.input} ${styles.xpNumber}`}
          />
        </>
      )}
    </span>
  );
}

function Pick({ p, disabled }: { p: PickableProject; disabled?: boolean }) {
  return (
    <li className={styles.pick}>
      <label className={styles.pickLabel}>
        <input type="checkbox" name="project" value={p.id} disabled={disabled} />
        <span>
          {p.name}
          {p.meta ? <span className={styles.pickMeta}>{p.meta}</span> : null}
        </span>
      </label>
      <XpChoice projectId={p.id} name={p.name} disabled={Boolean(disabled)} />
    </li>
  );
}

/**
 * Tick the projects to commit to and pick what each is worth. Finished projects are
 * set apart: they only count when the owner says so, because they'd earn XP at once.
 */
export function ProjectPicker({ projects }: { projects: PickableProject[] }) {
  const [includeFinished, setIncludeFinished] = useState(false);
  const open = projects.filter((p) => !p.finished);
  const finished = projects.filter((p) => p.finished);
  if (!projects.length) {
    return <p className={styles.muted}>Every project is already in a window. Add a project in the Studio first.</p>;
  }
  return (
    <>
      {open.length ? (
        <fieldset className={styles.picker}>
          <legend>Projects to finish</legend>
          <ul className={styles.commitments}>
            {open.map((p) => (
              <Pick key={p.id} p={p} />
            ))}
          </ul>
        </fieldset>
      ) : (
        <p className={styles.muted}>No unfinished projects are free to commit. Add one in the Studio.</p>
      )}
      {finished.length ? (
        <details className={styles.finished}>
          <summary>Already finished ({finished.length})</summary>
          <label className={styles.pickLabel}>
            <input
              type="checkbox"
              name="includeFinished"
              value="1"
              checked={includeFinished}
              onChange={(e) => setIncludeFinished(e.target.checked)}
            />
            <span>
              Count finished projects I tick below
              <span className={styles.pickMeta}>They’re done already, so each one earns its XP straight away.</span>
            </span>
          </label>
          <ul className={styles.commitments}>
            {finished.map((p) => (
              <Pick key={p.id} p={p} disabled={!includeFinished} />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
