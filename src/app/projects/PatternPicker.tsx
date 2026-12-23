"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { matchesTerms, searchTerms } from "@/lib/library/browse";
import type { LinkedPattern } from "@/lib/projects/patterns";
import { Button } from "@/ui/Button";
import { PatternImage } from "@/ui/PatternImage";
import { Sheet } from "@/ui/Sheet";
import { Rating } from "@/ui/StarRow";
import { patternImages } from "../patterns/images";
import { AddPatternForm } from "../patterns/new/AddPatternForm";
import { readPatternChoices } from "./actions";
import styles from "./patterns.module.css";

/** A pattern in one line: cover, name, designer and the owner's rating. */
export function PatternLine({ pattern, note }: { pattern: LinkedPattern; note?: string }) {
  const { verified, fallbacks } = patternImages(pattern);
  return (
    <>
      <PatternImage images={verified} fallbacks={fallbacks} />
      <span className={styles.text}>
        <span className={styles.name}>{pattern.name}</span>
        <span className={styles.designer}>
          {pattern.designer} <Rating value={pattern.rating} />
          {note ? <span>{note}</span> : null}
        </span>
      </span>
    </>
  );
}

type Library = { patterns: LinkedPattern[]; designers: string[]; categories: string[] };

type Props = {
  title: string;
  /** Patterns the project already has; shown, but not choosable. */
  attached: string[];
  busy?: boolean;
  error?: string | null;
  onChoose: (pattern: LinkedPattern) => void;
  onClose: () => void;
};

/** Finds a pattern in the library, or adds a new one, without leaving the page. */
export function PatternPicker({ title, attached, busy = false, error, onChoose, onClose }: Props) {
  const [library, setLibrary] = useState<Library | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const searchId = useId();

  const load = useCallback(async (): Promise<Library | null> => {
    const result = await readPatternChoices().catch(() => null);
    if (result?.ok) {
      setLibrary(result.value);
      setProblem(null);
      return result.value;
    }
    setProblem(result?.error ?? "Couldn’t reach your library. Check your connection and try again.");
    return null;
  }, []);

  useEffect(() => {
    // Read when the picker opens, so rows in a window don't each carry the whole library.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  /** A pattern just added (or found to be there already): use it, as if it was picked. */
  async function chooseById(id: string) {
    const pattern = (await load())?.patterns.find((p) => p.id === id);
    // It's in the library either way, so if that last read fails it can still be picked.
    if (pattern && !attached.includes(id)) onChoose(pattern);
    else setAdding(false);
  }

  const terms = searchTerms(q);
  const shown = library?.patterns.filter((p) => matchesTerms([p.name, p.designer, p.category], terms)) ?? [];

  return (
    <Sheet title={adding ? "Add a pattern" : title} onClose={onClose}>
      <div className={styles.picker}>
        {error || problem ? (
          <p className={styles.error} role="alert">
            {error ?? problem}
          </p>
        ) : null}
        {adding && library ? (
          <>
            <button type="button" className={styles.textButton} onClick={() => setAdding(false)}>
              ← Choose from the library
            </button>
            <AddPatternForm designers={library.designers} categories={library.categories} initialName={q.trim()} onAdded={chooseById} busy={busy} />
          </>
        ) : library ? (
          <>
            <label htmlFor={searchId} className="visually-hidden">
              Search your patterns
            </label>
            <input
              id={searchId}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, designer or category"
              autoComplete="off"
              autoFocus
              className={styles.search}
            />
            {shown.length ? (
              <ul className={styles.choices} aria-label="Patterns">
                {shown.map((p) => {
                  const has = attached.includes(p.id);
                  return (
                    <li key={p.id}>
                      <button type="button" className={styles.choice} disabled={busy || has} onClick={() => onChoose(p)}>
                        <PatternLine pattern={p} note={has ? "Already attached" : undefined} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.muted}>{library.patterns.length ? "No patterns match." : "Your library is empty so far."}</p>
            )}
            <div className={styles.actions}>
              <Button variant="quiet" onClick={() => setAdding(true)}>
                {q.trim() && !shown.length ? `Add “${q.trim()}” to your library` : "Add a new pattern"}
              </Button>
            </div>
          </>
        ) : problem ? (
          <div className={styles.actions}>
            <Button variant="quiet" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : (
          <p className={styles.muted} role="status">
            Loading your library…
          </p>
        )}
      </div>
    </Sheet>
  );
}
