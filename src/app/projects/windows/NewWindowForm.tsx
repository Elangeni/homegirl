"use client";

import { useActionState, useState } from "react";
import { DEFAULT_BONUS_XP } from "@/lib/projects/xp";
import { Button } from "@/ui/Button";
import { startWindow, type FormState } from "../actions";
import { ProjectPicker, type PickableProject } from "./ProjectPicker";
import styles from "./windows.module.css";

export function NewWindowForm({ projects }: { projects: PickableProject[] }) {
  // Made once per form, so submitting twice starts one window.
  const [id] = useState(() => crypto.randomUUID());
  const [state, action, pending] = useActionState<FormState, FormData>(startWindow, { status: "idle" });
  return (
    <form action={action} className={styles.form}>
      <input type="hidden" name="id" value={id} />
      <div className={styles.row}>
        <label className={styles.field}>
          <span>
            Name <span className={styles.hint}>(optional)</span>
          </span>
          <input name="name" maxLength={200} placeholder="Holiday Sewing" className={styles.input} />
        </label>
        <label className={styles.field}>
          <span>Bonus for finishing them all</span>
          <input
            name="bonus"
            type="number"
            inputMode="numeric"
            min={0}
            max={100000}
            step={1}
            defaultValue={DEFAULT_BONUS_XP}
            required
            className={styles.input}
          />
        </label>
      </div>
      <ProjectPicker projects={projects} />
      <div className={styles.actions}>
        <Button type="submit" disabled={pending || !projects.length}>
          {pending ? "Starting…" : "Start this window"}
        </Button>
      </div>
      {state.status === "error" ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
