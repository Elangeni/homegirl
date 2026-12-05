"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import type { FieldSpec } from "@/lib/library/fields";
import { Button } from "@/ui/Button";
import { OriginMark, type OriginKind } from "@/ui/OriginMark";
import { savePatternField, type EditState } from "./actions";
import styles from "./detail.module.css";

type Props = {
  patternId: string;
  spec: FieldSpec;
  value: string | null;
  origin: OriginKind | null;
  /** How the saved value reads on the page. */
  display: ReactNode;
  /** id of a <datalist> with values already in use. */
  suggestions?: string;
};

/** One field of a pattern: its value and origin, editable in place. */
export function FieldEditor({ patternId, spec, value, origin, display, suggestions }: Props) {
  const [state, action, pending] = useActionState<EditState, FormData>(savePatternField.bind(null, patternId, spec.field), {
    status: "idle",
  });
  const inputId = useId();
  // The editor stays open until a save succeeds after it was opened; the page has
  // already refreshed with the new value by then.
  const [openedAt, setOpenedAt] = useState<EditState | null>(null);
  const editing = openedAt !== null && (state === openedAt || state.status !== "saved");

  const hint = spec.required ? null : "Leave it blank to mark it as empty; it won't be filled in automatically.";

  return (
    <div className={styles.field}>
      <dt className={styles.fieldHead}>
        {editing ? <label htmlFor={inputId}>{spec.label}</label> : <span>{spec.label}</span>}
        {origin ? <OriginMark origin={origin} /> : null}
      </dt>
      <dd className={styles.fieldBody}>
        {editing ? (
          <form action={action} className={styles.editForm}>
            {spec.kind === "choice" ? (
              <select id={inputId} name="value" defaultValue={value ?? ""} className={styles.input} autoFocus>
                {spec.required ? null : <option value="">Not stated</option>}
                {spec.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : spec.kind === "long" ? (
              <textarea id={inputId} name="value" defaultValue={value ?? ""} rows={8} className={styles.input} autoFocus />
            ) : (
              <input
                id={inputId}
                name="value"
                type={spec.kind === "url" ? "url" : "text"}
                defaultValue={value ?? ""}
                list={suggestions}
                required={spec.required}
                placeholder={spec.kind === "url" ? "https://" : undefined}
                className={styles.input}
                autoFocus
              />
            )}
            {hint ? <p className={styles.hint}>{hint}</p> : null}
            <div className={styles.editActions}>
              <Button type="submit" disabled={pending}>
                {pending ? (spec.field === "product_url" ? "Saving and reading the page…" : "Saving…") : "Save"}
              </Button>
              <Button variant="quiet" onClick={() => setOpenedAt(null)} disabled={pending}>
                Cancel
              </Button>
            </div>
            {state.status === "error" && state !== openedAt ? (
              <p className={styles.error} role="alert">
                {state.message}
              </p>
            ) : null}
          </form>
        ) : (
          <div className={styles.valueRow}>
            <div className={styles.value}>{value ? display : <span className={styles.blank}>Not stated</span>}</div>
            <Button variant="quiet" className={styles.editButton} onClick={() => setOpenedAt(state)} aria-label={`Edit ${spec.label.toLowerCase()}`}>
              Edit
            </Button>
          </div>
        )}
        {!editing && state.status === "saved" && state.note ? (
          <p className={styles.note} role="status">
            {state.note}
          </p>
        ) : null}
      </dd>
    </div>
  );
}
