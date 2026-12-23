"use client";

import { useId, useOptimistic, useTransition } from "react";
import { STATUSES, type ProjectStatus } from "@/lib/projects/model";
import { celebrate } from "@/ui/Celebration";
import { changeStatus } from "./actions";
import { askAboutPatterns } from "./PatternAsk";
import styles from "./page.module.css";

/** Changes a project's status in one step, right from the list. */
export function StatusSelect({ projectId, status, name }: { projectId: string; status: ProjectStatus; name: string }) {
  const [shown, setShown] = useOptimistic(status);
  const [pending, start] = useTransition();
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="visually-hidden">
        Status of {name}
      </label>
      <select
        id={id}
        className={styles.status}
        data-status={shown}
        value={shown}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as ProjectStatus;
          start(async () => {
            setShown(next);
            const result = await changeStatus(projectId, next);
            if (result.status !== "saved") return;
            if (result.celebrate) celebrate(result.celebrate);
            if (result.ask) askAboutPatterns(result.ask);
          });
        }}
      >
        {STATUSES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </>
  );
}
