"use client";

import { useRouter } from "next/navigation";
import { archiveClub, deleteRecord, setCurrentSelection, setSelectionState } from "../../actions";
import { Confirm } from "../../_ui/Confirm";
import { FormError } from "../../_ui/fields";
import forms from "../../_ui/forms.module.css";
import { useAct } from "../../_ui/useAct";

export function SelectionActions({ id, title, state }: { id: string; title: string; state: "upcoming" | "current" | "past" }) {
  const { busy, error, run } = useAct();
  return (
    <>
      {state === "current" ? null : (
        <button type="button" className={forms.textButton} disabled={busy} aria-label={`Make ${title} the current selection`} onClick={() => run(() => setCurrentSelection(id))}>
          Reading it now
        </button>
      )}
      {state === "past" ? null : (
        <button type="button" className={forms.textButton} disabled={busy} aria-label={`Mark ${title} as discussed`} onClick={() => run(() => setSelectionState(id, "past"))}>
          Discussed
        </button>
      )}
      {state === "upcoming" ? null : (
        <button type="button" className={forms.textButton} disabled={busy} aria-label={`Move ${title} to coming up`} onClick={() => run(() => setSelectionState(id, "upcoming"))}>
          Move to coming up
        </button>
      )}
      <Confirm label="Remove" question={`Take ${title} off this club’s list? The book and your notes stay.`} yes="Remove" busy={busy} onYes={() => run(() => deleteRecord("selection", id))} />
      <FormError>{error}</FormError>
    </>
  );
}

export function LeaveClub({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useAct();
  return (
    <>
      <button type="button" className={forms.textButton} disabled={busy} onClick={() => run(() => archiveClub(id, !archived))}>
        {archived ? "Rejoin this club" : "I’ve left this club"}
      </button>
      <Confirm
        label="Delete club"
        busy={busy}
        question={`Delete ${name} with its selections, meetings and your discussion notes? This can’t be undone. The books stay on your shelf.`}
        onYes={() => run(() => deleteRecord("club", id), () => router.replace("/bookshelf/clubs"))}
      />
      <FormError>{error}</FormError>
    </>
  );
}
