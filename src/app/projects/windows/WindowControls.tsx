"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import type { Commitment } from "@/lib/projects/commitments";
import { Button } from "@/ui/Button";
import { celebrate } from "@/ui/Celebration";
import { addCommitments, changeCommitmentXp, dropCommitment, removeWindow, saveWindow, type FormState } from "../actions";
import { ProjectPicker, type PickableProject } from "./ProjectPicker";
import styles from "./windows.module.css";

function Problem({ state }: { state: FormState }) {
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

/** One commitment: its XP can change and it can leave the window until it's earned. */
export function CommitmentControls({ commitment, editable }: { commitment: Commitment; editable: boolean }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({ status: "idle" });
  const [xp, setXp] = useState(String(commitment.xp));
  if (!editable || commitment.earned) {
    return <span className={commitment.earned ? styles.done : styles.muted}>{commitment.earned ? `✦ ${commitment.xp} XP earned` : `${commitment.xp} XP`}</span>;
  }
  return (
    <span className={styles.xpSelect}>
      <label htmlFor={`cxp-${commitment.id}`} className="visually-hidden">
        XP for {commitment.project.name}
      </label>
      <input
        id={`cxp-${commitment.id}`}
        type="number"
        inputMode="numeric"
        min={1}
        max={100000}
        value={xp}
        disabled={pending}
        onChange={(e) => setXp(e.target.value)}
        onBlur={() => {
          if (xp === String(commitment.xp)) return;
          start(async () => setState(await changeCommitmentXp(commitment.id, xp)));
        }}
        className={`${styles.input} ${styles.xpNumber}`}
      />
      XP
      <button
        type="button"
        className={styles.textButton}
        disabled={pending}
        onClick={() => start(async () => setState(await dropCommitment(commitment.id)))}
      >
        Remove
      </button>
      <Problem state={state} />
    </span>
  );
}

export function AddMore({ windowId, projects }: { windowId: string; projects: PickableProject[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addCommitments.bind(null, windowId), { status: "idle" });
  useEffect(() => {
    if (state.status === "saved" && state.celebrate) celebrate(state.celebrate);
  }, [state]);
  return (
    <form action={action} className={styles.form}>
      <ProjectPicker projects={projects} />
      {projects.length ? (
        <div className={styles.actions}>
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add to this window"}
          </Button>
        </div>
      ) : null}
      <Problem state={state} />
    </form>
  );
}

export function WindowSettings({ windowId, name, bonus, complete }: { windowId: string; name: string | null; bonus: number; complete: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveWindow.bind(null, windowId), { status: "idle" });
  const [deleting, startDelete] = useTransition();
  const [deleteState, setDeleteState] = useState<FormState>({ status: "idle" });
  return (
    <form action={action} className={styles.form}>
      <div className={styles.row}>
        <label className={styles.field}>
          <span>
            Name <span className={styles.hint}>(optional)</span>
          </span>
          <input name="name" defaultValue={name ?? ""} maxLength={200} className={styles.input} />
        </label>
        <label className={styles.field}>
          <span>Bonus for finishing them all</span>
          <input
            name="bonus"
            type="number"
            inputMode="numeric"
            min={0}
            max={100000}
            defaultValue={bonus}
            disabled={complete}
            required
            className={styles.input}
          />
        </label>
      </div>
      <div className={styles.actions}>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        {!complete ? (
          <Button
            variant="quiet"
            disabled={deleting}
            onClick={() => {
              if (!window.confirm("Delete this window? Its projects stay in the Studio.")) return;
              startDelete(async () => setDeleteState(await removeWindow(windowId)));
            }}
          >
            Delete window
          </Button>
        ) : null}
      </div>
      <Problem state={state} />
      <Problem state={deleteState} />
    </form>
  );
}
