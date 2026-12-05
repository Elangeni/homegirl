"use client";

import { useTransition } from "react";
import { closeGoal } from "./actions";
import styles from "./page.module.css";

/** Closes a goal: it leaves the Studio page but keeps its history (and is in the export). */
export function CloseGoal({ goalId, name }: { goalId: string; name: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={styles.closeGoal}
      disabled={pending}
      onClick={() => {
        if (!window.confirm(`Close “${name}”? Its projects stay; the goal stops showing here.`)) return;
        start(async () => {
          await closeGoal(goalId, true);
        });
      }}
    >
      Close this goal
    </button>
  );
}
