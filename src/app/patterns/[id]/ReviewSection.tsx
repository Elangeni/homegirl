"use client";

import { useOptimistic, useState, type FormEvent } from "react";
import { DETAIL_RATINGS, hasReview, MAKE_AGAIN, REVIEW_TEXTS, reviewChanges, type PatternReview } from "@/lib/library/review-model";
import { Button } from "@/ui/Button";
import { Confirm } from "@/ui/Confirm";
import { Sheet } from "@/ui/Sheet";
import { StarInput } from "@/ui/StarInput";
import { Rating } from "@/ui/StarRow";
import { useAct } from "@/ui/useAct";
import { MakeAgainInput } from "../MakeAgainInput";
import styles from "../review.module.css";
import { removePatternReview, savePatternReview } from "./actions";

const PLACEHOLDER: Record<(typeof REVIEW_TEXTS)[number]["field"], string> = {
  review: "What you think of the pattern",
  futureNotes: "What you’d want to remember before making it again",
  alterations: "Changes you’d suggest to fit or construction",
};

/** Everything there is to say about a pattern. None of it is required. */
function ReviewForm({ patternId, saved, onDone }: { patternId: string; saved: PatternReview; onDone: () => void }) {
  const [review, setReview] = useState(saved);
  const { busy, error, run } = useAct();
  const set = (change: Partial<PatternReview>) => setReview((r) => ({ ...r, ...change }));

  function submit(event: FormEvent) {
    event.preventDefault();
    run(() => savePatternReview(patternId, reviewChanges(saved, review)), onDone);
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <StarInput label="Overall" min={1} value={review.rating} onChange={(rating) => set({ rating })} />
      <details className={styles.details} open={DETAIL_RATINGS.some((d) => saved[d.field] !== null)}>
        <summary>Rate the details</summary>
        <div className={styles.detailRatings}>
          {DETAIL_RATINGS.map((d) => (
            <StarInput key={d.field} label={d.label} min={1} value={review[d.field]} onChange={(value) => set({ [d.field]: value })} />
          ))}
        </div>
      </details>
      <MakeAgainInput value={review.makeAgain} onChange={(makeAgain) => set({ makeAgain })} />
      {REVIEW_TEXTS.map((t) => (
        <label key={t.field} className={styles.field}>
          <span>
            {t.label} <span className={styles.optional}>optional</span>
          </span>
          <textarea
            rows={t.field === "review" ? 5 : 3}
            maxLength={20000}
            placeholder={PLACEHOLDER[t.field]}
            value={review[t.field] ?? ""}
            onChange={(e) => set({ [t.field]: e.target.value })}
            className={styles.input}
          />
        </label>
      ))}
      <p className={styles.quiet}>These are about the pattern itself. Notes on one particular make go on its project.</p>
      <div className={styles.actions}>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button variant="quiet" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {hasReview(saved) ? (
        <Confirm
          label="Remove my rating and review"
          question="Remove your rating and everything you wrote about this pattern? This can’t be undone."
          yes="Remove"
          busy={busy}
          onYes={() => run(() => removePatternReview(patternId), onDone)}
        />
      ) : null}
    </form>
  );
}

/** The owner's own rating: stars save with one press, and the rest is there when wanted. */
export function ReviewSection({ patternId, review }: { patternId: string; review: PatternReview }) {
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useOptimistic(review.rating);
  const { error, run } = useAct();
  const details = DETAIL_RATINGS.filter((d) => review[d.field] !== null);
  const words = REVIEW_TEXTS.filter((t) => review[t.field]);
  const more = details.length > 0 || words.length > 0 || review.makeAgain !== null;

  return (
    <div className={styles.section}>
      <StarInput
        label="Overall"
        min={1}
        value={rating}
        onChange={(value) =>
          run(() => {
            setRating(value);
            return savePatternReview(patternId, { rating: value });
          })
        }
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {details.length || review.makeAgain ? (
        <dl className={styles.facts}>
          {review.makeAgain ? (
            <div>
              <dt>Make it again?</dt>
              <dd>{MAKE_AGAIN.find((m) => m.value === review.makeAgain)?.label}</dd>
            </div>
          ) : null}
          {details.map((d) => (
            <div key={d.field}>
              <dt>{d.label}</dt>
              <dd>
                <Rating value={review[d.field]} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {words.length ? (
        <dl className={styles.words}>
          {words.map((t) => (
            <div key={t.field}>
              <dt>{t.label}</dt>
              <dd>{review[t.field]}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className={styles.actions}>
        <Button variant="quiet" onClick={() => setEditing(true)}>
          {more ? "Edit review" : "Write a review"}
        </Button>
      </div>
      {editing ? (
        <Sheet title="Your review" onClose={() => setEditing(false)}>
          <ReviewForm patternId={patternId} saved={review} onDone={() => setEditing(false)} />
        </Sheet>
      ) : null}
    </div>
  );
}
