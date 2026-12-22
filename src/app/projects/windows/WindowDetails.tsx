"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/ui/Button";
import { removeWindow, renameWindow, saveBonus, type FormState } from "../actions";
import styles from "./windows.module.css";

export function Problem({ state }: { state: FormState }) {
  if (state.status === "error")
    return (
      <p className={styles.error} role="alert">
        {state.message}
      </p>
    );
  if (state.status === "saved" && state.note)
    return (
      <p className={styles.note} role="status">
        {state.note}
      </p>
    );
  return null;
}

export function WindowName({ windowId, name }: { windowId: string; name: string | null }) {
  const [state, action, pending] = useActionState<FormState, FormData>(renameWindow.bind(null, windowId), { status: "idle" });
  return (
    <form action={action} className={styles.form}>
      <div className={styles.inline}>
        <label className={styles.field}>
          <span>
            Window name <span className={styles.hint}>(optional)</span>
          </span>
          <input name="name" key={name} defaultValue={name ?? ""} maxLength={200} placeholder="Holiday Sewing" autoComplete="off" className={styles.input} />
        </label>
        <Button type="submit" variant="quiet" disabled={pending}>
          {pending ? "Saving…" : "Save name"}
        </Button>
      </div>
      <Problem state={state} />
    </form>
  );
}

/** The bonus and deleting: rarely needed, so tucked away. */
export function WindowExtras({ windowId, bonus }: { windowId: string; bonus: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveBonus.bind(null, windowId), { status: "idle" });
  const [deleting, startDelete] = useTransition();
  const [deleteState, setDeleteState] = useState<FormState>({ status: "idle" });
  return (
    <form action={action} className={styles.form}>
      <div className={styles.inline}>
        <label className={styles.field}>
          <span>Bonus XP for finishing them all</span>
          <input
            name="bonus"
            key={bonus}
            type="number"
            inputMode="numeric"
            min={0}
            max={100000}
            defaultValue={bonus}
            required
            className={styles.input}
          />
        </label>
        <Button type="submit" variant="quiet" disabled={pending}>
          {pending ? "Saving…" : "Save bonus"}
        </Button>
        <Button
          variant="quiet"
          disabled={deleting}
          onClick={() => {
            if (!window.confirm("Delete this window? Its projects go back to your backlog.")) return;
            startDelete(async () => setDeleteState(await removeWindow(windowId)));
          }}
        >
          Delete window
        </Button>
      </div>
      <Problem state={state} />
      <Problem state={deleteState} />
    </form>
  );
}
