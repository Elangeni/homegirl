"use client";

import { useActionState, useEffect } from "react";
import type { Project } from "@/lib/projects/data";
import { PROJECT_CRAFTS, STATUSES } from "@/lib/projects/model";
import { Button } from "@/ui/Button";
import { celebrate } from "@/ui/Celebration";
import { archiveProject, saveProject, type FormState } from "../actions";
import styles from "./project.module.css";

type Props = { project: Project; patterns: { id: string; name: string; designer: string }[] };

/** Every field of a project on one form; nothing here measures progress. */
export function ProjectForm({ project, patterns }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveProject.bind(null, project.id), { status: "idle" });
  useEffect(() => {
    if (state.status === "saved" && state.celebrate) celebrate(state.celebrate);
  }, [state]);
  return (
    <form action={action} className={styles.form}>
      <label className={styles.field}>
        <span>Name</span>
        <input name="name" defaultValue={project.name} required maxLength={200} className={styles.input} />
      </label>
      <div className={styles.row}>
        <label className={styles.field}>
          <span>Craft</span>
          <select name="craft" defaultValue={project.craft} className={styles.input}>
            {PROJECT_CRAFTS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Status</span>
          <select name="status" defaultValue={project.status} className={styles.input}>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={styles.field}>
        <span>Pattern (optional)</span>
        <select name="patternId" defaultValue={project.patternId ?? ""} className={styles.input}>
          <option value="">No pattern linked</option>
          {patterns.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.designer ? ` — ${p.designer}` : ""}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>Notes (optional)</span>
        <textarea name="notes" defaultValue={project.notes ?? ""} rows={8} maxLength={20000} className={styles.input} />
      </label>
      <label className={styles.field}>
        <span>{project.imagePath ? "Replace photo" : "Photo (optional, up to 4 MB)"}</span>
        <input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" className={styles.file} />
      </label>
      {project.imagePath ? (
        <label className={styles.check}>
          <input type="checkbox" name="removeImage" value="1" /> Remove the photo
        </label>
      ) : null}
      <div className={styles.actions}>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button variant="quiet" disabled={pending} onClick={() => archiveProject(project.id, !project.archivedAt)}>
          {project.archivedAt ? "Restore from archive" : "Archive"}
        </Button>
      </div>
      {state.status === "error" ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : state.status === "saved" ? (
        <p className={styles.note} role="status">
          Saved.
        </p>
      ) : null}
    </form>
  );
}
