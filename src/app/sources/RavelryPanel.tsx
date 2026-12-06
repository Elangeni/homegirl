"use client";

import { useRef, useState } from "react";
import type { RavelrySyncSummary } from "@/lib/ravelry/sync";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { syncRavelryNow } from "./ravelry-actions";
import styles from "./page.module.css";

type Totals = { processed: number; newPatterns: number; covers: number; skipped: number };

/** Runs the Ravelry sync now, in small batches, showing progress. Safe to stop and start again. */
export function RavelryPanel({ configured }: { configured: boolean }) {
  const [running, setRunning] = useState(false);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  async function run() {
    stop.current = false;
    setRunning(true);
    setError(null);
    let sum: Totals = { processed: 0, newPatterns: 0, covers: 0, skipped: 0 };
    setTotals(sum);
    try {
      while (!stop.current) {
        const result = await syncRavelryNow();
        if (!result.ok) {
          setError(`${result.message} Running it again is safe.`);
          break;
        }
        const s: RavelrySyncSummary = result.summary;
        sum = {
          processed: sum.processed + s.processed,
          newPatterns: sum.newPatterns + s.newPatterns,
          covers: sum.covers + s.covers,
          skipped: sum.skipped + s.skipped,
        };
        setTotals(sum);
        setLeft(s.remaining);
        if (s.remaining === 0 || s.processed === 0) break;
      }
    } finally {
      setRunning(false);
    }
  }

  if (!configured) return null;
  return (
    <div className={styles.form}>
      <div className={styles.actions}>
        <Button onClick={run} disabled={running}>
          {running ? "Syncing Ravelry…" : "Sync Ravelry now"}
        </Button>
        {running ? (
          <Button variant="quiet" onClick={() => (stop.current = true)}>
            Stop after this batch
          </Button>
        ) : null}
      </div>
      {totals ? (
        <Notice title={running ? `Working… ${left ?? "?"} left` : "Finished this run"} role="status">
          {totals.processed} library items filed: {totals.newPatterns} new patterns, {totals.covers} covers saved
          {totals.skipped ? `, ${totals.skipped} skipped (not knitting or crochet)` : ""}.
        </Notice>
      ) : null}
      {error ? <Notice tone="attention" title={error} role="alert" /> : null}
    </div>
  );
}
