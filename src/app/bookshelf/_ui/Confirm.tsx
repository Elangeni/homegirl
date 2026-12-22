"use client";

import { useState } from "react";
import { Button } from "@/ui/Button";
import styles from "./forms.module.css";

/** A quiet button that asks once, in place, before doing something that can't be undone. */
export function Confirm({ label, question, yes = "Delete", onYes, busy = false }: { label: string; question: string; yes?: string; onYes: () => void; busy?: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className={styles.textButton} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <div className={styles.confirm} role="group" aria-label={label}>
      <p>{question}</p>
      <div className={styles.actions}>
        <Button autoFocus variant="quiet" onClick={() => setAsking(false)}>
          Keep it
        </Button>
        <Button disabled={busy} onClick={onYes}>
          {yes}
        </Button>
      </div>
    </div>
  );
}
