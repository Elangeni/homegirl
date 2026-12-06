"use client";

import { useRef, useState } from "react";
import type { InboundMessage } from "@/lib/intake/message";
import { looksLikePatternPurchase, parseMessage, splitMbox, takeWholeMessages } from "@/lib/intake/mbox";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { importTakeoutBatch } from "./takeout-actions";
import styles from "./page.module.css";

type Progress = { scanned: number; chosen: number; added: number; alreadyHad: number; skipped: number };
const MAX_BATCH = 40;
const MAX_BATCH_CHARS = 3_000_000;
const MAX_FIELD = 2_000_000;

/**
 * Reads a Takeout .mbox in the browser, a chunk at a time, and sends only the emails
 * that look like pattern purchases, in small batches. The file itself is never uploaded.
 */
export function TakeoutForm() {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onlyPurchases, setOnlyPurchases] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const stop = useRef(false);

  async function run() {
    const file = input.current?.files?.[0];
    if (!file) {
      setError("Choose the .mbox file from your Takeout download first.");
      return;
    }
    stop.current = false;
    setRunning(true);
    setError(null);
    const p: Progress = { scanned: 0, chosen: 0, added: 0, alreadyHad: 0, skipped: 0 };
    setProgress({ ...p });
    let batch: InboundMessage[] = [];
    let batchChars = 0;

    const send = async () => {
      if (!batch.length) return;
      const result = await importTakeoutBatch(batch);
      batch = [];
      batchChars = 0;
      if (!result.ok) throw new Error(result.message);
      p.added += result.added;
      p.alreadyHad += result.alreadyHad;
      setProgress({ ...p });
    };
    const take = async (raws: string[]) => {
      for (const raw of raws) {
        p.scanned++;
        const m = parseMessage(raw);
        if (!m || (onlyPurchases && !looksLikePatternPurchase(m))) continue;
        if ((m.html?.length ?? 0) > MAX_FIELD || (m.text?.length ?? 0) > MAX_FIELD) {
          p.skipped++;
          continue;
        }
        p.chosen++;
        const size = JSON.stringify(m).length;
        if (batch.length >= MAX_BATCH || batchChars + size > MAX_BATCH_CHARS) await send();
        batch.push(m);
        batchChars += size;
      }
      setProgress({ ...p });
    };

    try {
      const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (!stop.current) {
        const { value, done } = await reader.read();
        if (done) {
          await take(splitMbox(buffer));
          break;
        }
        buffer += value;
        const { messages, rest } = takeWholeMessages(buffer);
        buffer = rest;
        await take(messages);
      }
      await send();
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "Something went wrong."} Running it again is safe: emails already kept are skipped.`);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className={styles.form}>
      <label className={styles.text}>
        Takeout mailbox (.mbox){" "}
        <input ref={input} type="file" accept=".mbox,application/mbox,text/plain" disabled={running} />
      </label>
      <label className={styles.text}>
        <input type="checkbox" checked={onlyPurchases} onChange={(e) => setOnlyPurchases(e.target.checked)} disabled={running} /> Only
        emails that look like pattern purchases (the same words as the Gmail filter)
      </label>
      <div className={styles.actions}>
        <Button onClick={run} disabled={running}>
          {running ? "Reading the mailbox…" : "Import history"}
        </Button>
        {running ? (
          <Button variant="quiet" onClick={() => (stop.current = true)}>
            Stop
          </Button>
        ) : null}
      </div>
      {progress ? (
        <Notice title={running ? "Working…" : "Finished reading the mailbox"} role="status">
          {progress.scanned} emails looked at, {progress.chosen} chosen: {progress.added} kept to be read tonight,{" "}
          {progress.alreadyHad} already in Homegirl
          {progress.skipped ? `, ${progress.skipped} too large to keep` : ""}.
        </Notice>
      ) : null}
      {error ? <Notice tone="attention" title={error} role="alert" /> : null}
    </div>
  );
}
