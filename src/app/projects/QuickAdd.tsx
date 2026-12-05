"use client";

import { useActionState, useEffect, useRef } from "react";
import { PROJECT_CRAFTS } from "@/lib/projects/model";
import { Button } from "@/ui/Button";
import { addProject, type FormState } from "./actions";
import styles from "./page.module.css";

/** Add a project with just a name and craft; everything else can wait. */
export function QuickAdd() {
  const [state, action, pending] = useActionState<FormState, FormData>(addProject, { status: "idle" });
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "saved") form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} className={styles.quickAdd}>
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
      <Button type="submit" disabled={pending}>
        {pending ? "Adding…" : "Add"}
      </Button>
      {state.status === "error" ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
