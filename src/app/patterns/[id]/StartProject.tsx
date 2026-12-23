"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { PROJECT_CRAFTS, STATUSES } from "@/lib/projects/model";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";
import { useAct } from "@/ui/useAct";
import { addProject } from "../../projects/actions";
import styles from "../review.module.css";

type Props = { pattern: { id: string; name: string; craft: string }; again: boolean };

/** Starts a project with this pattern attached. The pattern's own record isn't copied. */
export function StartProject({ pattern, again }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAct();
  // Kept across retries of the same form, so a repeated save makes one project.
  const id = useRef<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    id.current ??= crypto.randomUUID();
    const input = {
      id: id.current,
      name: String(form.get("name")),
      craft: String(form.get("craft")),
      status: String(form.get("status")),
      patternIds: [pattern.id],
    };
    run(
      () => addProject(input),
      (projectId) => {
        id.current = null;
        setOpen(false);
        router.push(`/projects/${projectId}`);
      },
    );
  }

  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>
        {again ? "Start another project" : "Start a project"}
      </Button>
      {open ? (
        <Sheet title="New project" onClose={() => setOpen(false)}>
          <form onSubmit={submit} className={styles.form}>
            <label className={styles.field}>
              <span>Project name</span>
              <input name="name" defaultValue={pattern.name} required maxLength={200} autoComplete="off" className={styles.input} />
            </label>
            <label className={styles.field}>
              <span>Craft</span>
              <select name="craft" defaultValue={pattern.craft} className={styles.input}>
                {PROJECT_CRAFTS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>Status</span>
              <select name="status" defaultValue="planned" className={styles.input}>
                {STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <p className={styles.quiet}>“{pattern.name}” will be attached. You can add notes, a photo and more patterns next.</p>
            <div className={styles.actions}>
              <Button type="submit" disabled={busy}>
                {busy ? "Adding…" : "Add project"}
              </Button>
            </div>
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
          </form>
        </Sheet>
      ) : null}
    </>
  );
}
