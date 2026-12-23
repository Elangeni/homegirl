"use client";

import { useRef, useState, type FormEvent } from "react";
import { PROJECT_CRAFTS } from "@/lib/projects/model";
import type { LinkedPattern } from "@/lib/projects/patterns";
import { Button } from "@/ui/Button";
import { useAct } from "@/ui/useAct";
import { addProject } from "./actions";
import { PatternLine, PatternPicker } from "./PatternPicker";
import patternStyles from "./patterns.module.css";
import styles from "./page.module.css";

/** Add a project with just a name and craft, and patterns if it has any; everything else can wait. */
export function QuickAdd() {
  const { busy, error, run } = useAct();
  const [patterns, setPatterns] = useState<LinkedPattern[]>([]);
  const [picking, setPicking] = useState(false);
  // Kept across retries of the same project, so a repeated save makes one.
  const id = useRef<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    // By hand rather than a form action, which would clear the name when something needs fixing.
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    id.current ??= crypto.randomUUID();
    const input = { id: id.current, name: String(data.get("name")), craft: String(data.get("craft")), patternIds: patterns.map((p) => p.id) };
    run(
      () => addProject(input),
      () => {
        id.current = null;
        form.reset();
        setPatterns([]);
      },
    );
  }

  return (
    <div className={patternStyles.attached}>
      <form onSubmit={submit} className={styles.quickAdd}>
        <label htmlFor="new-project" className="visually-hidden">
          New project name
        </label>
        <input id="new-project" name="name" required maxLength={200} placeholder="New project" className={styles.input} />
        <label htmlFor="new-project-craft" className="visually-hidden">
          Craft
        </label>
        <select id="new-project-craft" name="craft" defaultValue="sewing" className={styles.input}>
          {PROJECT_CRAFTS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={busy}>
          {busy ? "Adding…" : "Add"}
        </Button>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </form>
      {patterns.length ? (
        <ul className={patternStyles.list} aria-label="Patterns for the new project">
          {patterns.map((p) => (
            <li key={p.id} className={patternStyles.item}>
              <span className={patternStyles.pattern}>
                <PatternLine pattern={p} />
              </span>
              <button
                type="button"
                className={patternStyles.textButton}
                aria-label={`Leave out ${p.name}`}
                onClick={() => setPatterns((list) => list.filter((x) => x.id !== p.id))}
              >
                Leave out
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" className={patternStyles.textButton} onClick={() => setPicking(true)}>
        {patterns.length ? "Use another pattern too" : "Use a pattern from your library"}
      </button>
      {picking ? (
        <PatternPicker
          title="Choose a pattern"
          attached={patterns.map((p) => p.id)}
          onClose={() => setPicking(false)}
          onChoose={(p) => {
            setPatterns((list) => [...list, p]);
            setPicking(false);
          }}
        />
      ) : null}
    </div>
  );
}
