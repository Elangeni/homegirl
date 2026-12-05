"use client";

import { useRef, useState } from "react";
import type { BatchSummary } from "@/lib/enrich/run";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { enrichNextBatch } from "./enrich-actions";
import styles from "./page.module.css";

type Totals = Omit<BatchSummary, "remaining">;
const empty: Totals = {
  processed: 0, matched: 0, suggested: 0, notFound: 0, fieldsFilled: 0, covers: 0, lineDrawings: 0, imageFailures: 0, reviewItems: 0, blocked: {},
};

function add(a: Totals, b: BatchSummary): Totals {
  return {
    processed: a.processed + b.processed,
    matched: a.matched + b.matched,
    suggested: a.suggested + b.suggested,
    notFound: a.notFound + b.notFound,
    fieldsFilled: a.fieldsFilled + b.fieldsFilled,
    covers: a.covers + b.covers,
    lineDrawings: a.lineDrawings + b.lineDrawings,
    imageFailures: a.imageFailures + b.imageFailures,
    reviewItems: a.reviewItems + b.reviewItems,
    blocked: { ...a.blocked, ...b.blocked },
  };
}

/** Runs the backfill in small batches, showing progress. Safe to stop and start again. */
export function EnrichPanel() {
  const [running, setRunning] = useState(false);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  async function run() {
    stop.current = false;
    setRunning(true);
    setError(null);
    let sum = empty;
    setTotals(sum);
    try {
      while (!stop.current) {
        const result = await enrichNextBatch();
        if (!result.ok) {
          setError(`${result.message} Running it again is safe.`);
          break;
        }
        sum = add(sum, result.summary);
        setTotals(sum);
        setRemaining(result.summary.remaining);
        if (result.summary.remaining === 0 || result.summary.processed === 0) break;
      }
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className={styles.form}>
      <div className={styles.actions}>
        <Button onClick={run} disabled={running}>
          {running ? "Looking up patterns…" : "Find covers and details"}
        </Button>
        {running ? (
          <Button variant="quiet" onClick={() => (stop.current = true)}>
            Stop after this batch
          </Button>
        ) : null}
      </div>
      {totals ? (
        <Notice title={running ? `Working… ${remaining ?? "?"} left` : "Finished this run"} role="status">
          {totals.processed} looked up: {totals.matched} matched, {totals.covers} covers and {totals.lineDrawings} line drawings
          saved, {totals.fieldsFilled} fields filled, {totals.suggested} possible matches and {totals.reviewItems} items sent to
          review, {totals.notFound} not found (tried again another day).
        </Notice>
      ) : null}
      {totals && Object.keys(totals.blocked).length ? (
        <Notice tone="delayed" tag="Site refused" title="Some shops don’t allow automated requests">
          {Object.entries(totals.blocked)
            .map(([label, detail]) => `${label}: ${detail}`)
            .join(" ")}{" "}
          Their patterns stay as they are; a link or image can be added by hand.
        </Notice>
      ) : null}
      {error ? <Notice tone="attention" title={error} role="alert" /> : null}
    </div>
  );
}
