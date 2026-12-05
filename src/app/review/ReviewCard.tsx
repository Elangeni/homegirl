"use client";

import Link from "next/link";
import { useActionState, useId, useState } from "react";
import type { ReviewEntry } from "@/lib/review/queue";
import { Button } from "@/ui/Button";
import { resolveItem, type ResolveState } from "./actions";
import styles from "./page.module.css";

const ACCEPT_LABEL: Record<ReviewEntry["shape"], string> = {
  value: "Accept",
  link: "Confirm link",
  names: "Accept",
  name: "Accept",
};

function Value({ entry, value }: { entry: ReviewEntry; value: string | null }) {
  if (value == null) return <span className={styles.muted}>blank</span>;
  if (entry.shape === "link" && URL.canParse(value)) {
    return (
      <a href={value} target="_blank" rel="noreferrer" className={styles.link}>
        {value}
      </a>
    );
  }
  return <>{entry.options?.find((o) => o.value === value)?.label ?? value}</>;
}

/** One open question: what's suggested, why, and accept / edit / dismiss. */
export function ReviewCard({ entry }: { entry: ReviewEntry }) {
  const [state, action, pending] = useActionState<ResolveState, FormData>(resolveItem.bind(null, entry.id), { status: "idle" });
  const [editing, setEditing] = useState(entry.shape === "names" || entry.shape === "name");
  const inputId = useId();
  const canAccept = entry.proposed != null && entry.shape !== "names" && entry.shape !== "name";

  return (
    <li className={styles.card}>
      <p className={styles.subject}>
        {entry.patternId ? (
          <Link href={`/patterns/${entry.patternId}`} className={styles.link}>
            {entry.subject}
          </Link>
        ) : (
          entry.subject
        )}
      </p>
      <dl className={styles.facts}>
        <dt>Field</dt>
        <dd>{entry.fieldLabel}</dd>
        {entry.shape === "value" || entry.shape === "link" ? (
          <>
            <dt>Now</dt>
            <dd>
              <Value entry={entry} value={entry.current} />
            </dd>
          </>
        ) : null}
        {entry.proposed != null ? (
          <>
            <dt>Suggested</dt>
            <dd>
              <Value entry={entry} value={entry.proposed} />
            </dd>
          </>
        ) : null}
        {entry.reason ? (
          <>
            <dt>Why</dt>
            <dd>{entry.reason}</dd>
          </>
        ) : null}
        {entry.sourceUrl ? (
          <>
            <dt>Source</dt>
            <dd>
              <a href={entry.sourceUrl} target="_blank" rel="noreferrer" className={styles.link}>
                {entry.sourceUrl.startsWith("https://mail.google.com/") ? "Receipt email" : "Page it came from"}
              </a>
            </dd>
          </>
        ) : null}
      </dl>

      <form action={action} className={styles.cardForm}>
        {editing ? (
          <>
            <label htmlFor={inputId} className={styles.muted}>
              {entry.shape === "names"
                ? "The patterns in this bundle, one per line"
                : entry.shape === "name"
                  ? "The full pattern name"
                  : `Your ${entry.fieldLabel.toLowerCase()}`}
            </label>
            {entry.shape === "names" ? (
              <textarea id={inputId} name="value" rows={5} className={styles.input} />
            ) : entry.options ? (
              <select id={inputId} name="value" defaultValue={entry.proposed ?? entry.current ?? ""} className={styles.input}>
                <option value="">Not stated</option>
                {entry.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={inputId}
                name="value"
                type={entry.shape === "link" ? "url" : "text"}
                defaultValue={entry.shape === "name" ? "" : (entry.proposed ?? entry.current ?? "")}
                className={styles.input}
              />
            )}
          </>
        ) : null}
        <div className={styles.cardActions}>
          {editing ? (
            <Button type="submit" name="action" value="edit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          ) : canAccept ? (
            <Button type="submit" name="action" value="accept" disabled={pending}>
              {pending ? "Saving…" : ACCEPT_LABEL[entry.shape]}
            </Button>
          ) : null}
          {!editing ? (
            <Button variant="quiet" onClick={() => setEditing(true)} disabled={pending}>
              Edit
            </Button>
          ) : canAccept ? (
            <Button variant="quiet" onClick={() => setEditing(false)} disabled={pending}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" name="action" value="dismiss" variant="quiet" disabled={pending} formNoValidate>
            Dismiss
          </Button>
        </div>
        {state.status === "error" ? (
          <p className={styles.error} role="alert">
            {state.message}
          </p>
        ) : null}
      </form>
    </li>
  );
}
