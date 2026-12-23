"use client";

import Link from "next/link";
import { useState } from "react";
import type { LinkedPattern } from "@/lib/projects/patterns";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";
import { useAct } from "@/ui/useAct";
import { attachPattern, removePatternFromProject, swapPattern } from "./actions";
import { PatternLine, PatternPicker } from "./PatternPicker";
import styles from "./patterns.module.css";

type Props = {
  project: { id: string; name: string };
  patterns: LinkedPattern[];
  /** Inside a list of projects: just the patterns, with changing them a press away. */
  compact?: boolean;
};

/** The patterns a project uses. Attaching, replacing and detaching save at once. */
export function ProjectPatterns({ project, patterns, compact = false }: Props) {
  const [open, setOpen] = useState<{ view: "manage" } | { view: "pick"; replacing: LinkedPattern | null } | null>(null);
  const { busy, error, run, setError } = useAct();
  const close = () => {
    setError(null);
    setOpen(null);
  };
  const pick = (replacing: LinkedPattern | null) => {
    setError(null);
    setOpen({ view: "pick", replacing });
  };

  const problem = error ? (
    <p className={styles.error} role="alert">
      {error}
    </p>
  ) : null;

  const editable = (
    <ul className={styles.list}>
      {patterns.map((p) => (
        <li key={p.id} className={styles.item}>
          <Link href={`/patterns/${p.id}`} className={styles.pattern}>
            <PatternLine pattern={p} />
          </Link>
          <span className={styles.itemActions}>
            <button type="button" className={styles.textButton} disabled={busy} aria-label={`Replace ${p.name}`} onClick={() => pick(p)}>
              Replace
            </button>
            <button
              type="button"
              className={styles.textButton}
              disabled={busy}
              aria-label={`Detach ${p.name} from ${project.name}`}
              onClick={() => run(() => removePatternFromProject(project.id, p.id))}
            >
              Detach
            </button>
          </span>
        </li>
      ))}
    </ul>
  );

  const attach = (
    <div className={styles.actions}>
      <Button variant="quiet" disabled={busy} onClick={() => pick(null)}>
        {patterns.length ? "Attach another pattern" : "Attach pattern"}
      </Button>
    </div>
  );

  return (
    <div className={`${styles.attached} ${compact ? styles.compact : ""}`}>
      {compact ? (
        <>
          {patterns.length ? (
            <ul className={styles.list}>
              {patterns.map((p) => (
                <li key={p.id}>
                  <Link href={`/patterns/${p.id}`} className={styles.pattern}>
                    <PatternLine pattern={p} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            className={styles.textButton}
            aria-label={patterns.length ? `Change patterns for ${project.name}` : `Attach a pattern to ${project.name}`}
            onClick={() => (patterns.length ? setOpen({ view: "manage" }) : pick(null))}
          >
            {patterns.length ? "Change patterns" : "Attach pattern"}
          </button>
        </>
      ) : (
        <>
          {patterns.length ? editable : <p className={styles.muted}>None attached. That’s fine for anything self-drafted.</p>}
          {open ? null : problem}
          {attach}
        </>
      )}
      {open?.view === "manage" ? (
        <Sheet title={`Patterns for ${project.name}`} onClose={close}>
          <div className={styles.picker}>
            {patterns.length ? editable : <p className={styles.muted}>No patterns attached.</p>}
            {problem}
            {attach}
          </div>
        </Sheet>
      ) : null}
      {open?.view === "pick" ? (
        <PatternPicker
          title={open.replacing ? `Replace “${open.replacing.name}”` : "Attach a pattern"}
          attached={patterns.map((p) => p.id)}
          busy={busy}
          error={error}
          onClose={close}
          onChoose={(p) => {
            const { replacing } = open;
            run(() => (replacing ? swapPattern(project.id, replacing.id, p.id) : attachPattern(project.id, p.id)), close);
          }}
        />
      ) : null}
    </div>
  );
}
