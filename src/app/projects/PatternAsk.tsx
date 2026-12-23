"use client";

import { useEffect, useState, type FormEvent } from "react";
import { reviewChanges } from "@/lib/library/review-model";
import type { PatternAsk } from "@/lib/projects/patterns";
import { Button } from "@/ui/Button";
import { StarInput } from "@/ui/StarInput";
import { useAct } from "@/ui/useAct";
import { savePatternReview } from "../patterns/[id]/actions";
import { MakeAgainInput } from "../patterns/MakeAgainInput";
import review from "../patterns/review.module.css";
import styles from "./patterns.module.css";

const EVENT = "homegirl:pattern-ask";

/** Offers to rate a finished project's patterns, on whatever page has <PatternAsks /> mounted. */
export function askAboutPatterns(ask: PatternAsk) {
  window.dispatchEvent(new CustomEvent<PatternAsk>(EVENT, { detail: ask }));
}

/**
 * Starts from what's already saved and sends only what changes, so an earlier rating or
 * note is never written over by leaving it alone.
 */
function AskForm({ pattern, last, onDone }: { pattern: PatternAsk["patterns"][number]; last: boolean; onDone: () => void }) {
  const [answers, setAnswers] = useState(pattern.review);
  const { busy, error, run } = useAct();
  const set = (change: Partial<typeof answers>) => setAnswers((a) => ({ ...a, ...change }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const changes = reviewChanges(pattern.review, answers);
    if (Object.keys(changes).length) run(() => savePatternReview(pattern.id, changes), onDone);
    else onDone();
  }

  return (
    <form onSubmit={submit} className={styles.askForm}>
      <StarInput
        label={pattern.review.rating === null ? "Rate the pattern" : "Your rating so far"}
        min={1}
        value={answers.rating}
        onChange={(rating) => set({ rating })}
      />
      <MakeAgainInput value={answers.makeAgain} onChange={(makeAgain) => set({ makeAgain })} />
      <label className={review.field}>
        <span>
          What would you change next time? <span className={review.optional}>optional</span>
        </span>
        <textarea
          rows={3}
          maxLength={20000}
          value={answers.futureNotes ?? ""}
          onChange={(e) => set({ futureNotes: e.target.value })}
          className={review.input}
        />
      </label>
      <div className={styles.actions}>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button variant="quiet" disabled={busy} onClick={onDone}>
          {last ? "Not now" : "Skip this one"}
        </Button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** Listens for finished projects. The project is already saved by now; this is only an offer. */
export function PatternAsks() {
  const [ask, setAsk] = useState<(PatternAsk & { index: number; key: number }) | null>(null);

  useEffect(() => {
    const onAsk = (e: Event) => setAsk({ ...(e as CustomEvent<PatternAsk>).detail, index: 0, key: Date.now() });
    window.addEventListener(EVENT, onAsk);
    return () => {
      window.removeEventListener(EVENT, onAsk);
      // Leaving the page is an answer too: it doesn't come back with the page.
      setAsk(null);
    };
  }, []);

  const pattern = ask?.patterns[ask.index];
  const next = () => setAsk((a) => (a && a.index + 1 < a.patterns.length ? { ...a, index: a.index + 1 } : null));
  return (
    <>
      <p className="visually-hidden" role="status">
        {ask ? `“${ask.projectName}” is finished. You can rate its pattern at the end of the page.` : ""}
      </p>
      {ask && pattern ? (
        <section
          className={styles.ask}
          aria-labelledby="pattern-ask"
          onKeyDown={(e) => {
            if (e.key === "Escape") setAsk(null);
          }}
        >
          <div className={styles.askHead}>
            <div>
              <h2 id="pattern-ask" className={styles.askTitle}>
                How was the pattern?
              </h2>
              <p>
                {pattern.name}
                {pattern.designer ? ` by ${pattern.designer}` : ""}
                {ask.patterns.length > 1 ? ` (${ask.index + 1} of ${ask.patterns.length})` : ""}
              </p>
              <p className={styles.muted}>The pattern itself, whatever you think of how this one turned out.</p>
            </div>
            <button type="button" className={styles.close} aria-label="Dismiss" onClick={() => setAsk(null)}>
              ×
            </button>
          </div>
          <AskForm key={`${ask.key}-${pattern.id}`} pattern={pattern} last={ask.index + 1 === ask.patterns.length} onDone={next} />
        </section>
      ) : null}
    </>
  );
}
