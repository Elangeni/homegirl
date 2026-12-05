"use client";

import { useActionState } from "react";
import { Button } from "@/ui/Button";
import { setUpGoal, type FormState } from "../../actions";
import styles from "../../[id]/project.module.css";

const EXAMPLE = `Discovery Jacket for me (sewing)
Trousers, pair 1 (sewing) OR Corduroy jeans (sewing)
East Burra Cardigan (knitting) [in progress]
Navy leather tote (leatherwork) [completed]`;

/** A goal's fixed baseline, typed once. Later projects never change it. */
export function GoalForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(setUpGoal, { status: "idle" });
  return (
    <form action={action} className={styles.form}>
      <label className={styles.field}>
        <span>Goal name</span>
        <input name="name" required maxLength={200} defaultValue="Finish 60% of my backlog before buying fabric or yarn" className={styles.input} />
      </label>
      <label className={styles.field}>
        <span>Rules (optional)</span>
        <textarea
          name="rules"
          rows={3}
          className={styles.input}
          defaultValue="Notions are exempt. Using fabric or yarn I already own is exempt. Projects can be done in any order; alternatives use materials I already own."
        />
      </label>
      <label className={styles.field}>
        <span>The projects, one slot per line</span>
        <textarea name="slots" required rows={16} className={styles.input} placeholder={EXAMPLE} />
      </label>
      <p className={styles.note}>
        Join alternatives with OR: finishing either earns that slot’s one credit. Add a craft in parentheses and a status in
        brackets (planned, in progress, paused, completed); no status means planned.
      </p>
      <label className={styles.field}>
        <span>Slots to complete</span>
        <input name="required" type="number" min={1} max={100} required defaultValue={9} className={styles.input} />
      </label>
      <div className={styles.actions}>
        <Button type="submit" disabled={pending}>
          {pending ? "Setting up…" : "Set up the goal"}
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
