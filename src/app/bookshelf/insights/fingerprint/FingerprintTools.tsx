"use client";

import { useState } from "react";
import { Button } from "@/ui/Button";
import { answerClaim, askClaude, undoAnswer } from "../../actions";
import { FormError, TextArea } from "../../_ui/fields";
import forms from "../../_ui/forms.module.css";
import { useAct } from "../../_ui/useAct";

export function AskClaude({ again }: { again: boolean }) {
  const { busy, error, run } = useAct();
  return (
    <div className={forms.form}>
      <div>
        <Button disabled={busy} onClick={() => run(askClaude)}>
          {busy ? "Claude is reading…" : again ? "Read it again with what’s changed" : "Ask Claude"}
        </Button>
      </div>
      <p role="status" className={busy ? forms.about : "visually-hidden"}>
        {busy ? "This can take a minute or two." : ""}
      </p>
      <FormError>{error}</FormError>
    </div>
  );
}

/** Wrong or not quite: a dismissed claim stays gone, and a correction is remembered. */
export function ClaimAnswer({ claimKey, claim }: { claimKey: string; claim: string }) {
  const { busy, error, run } = useAct();
  const [writing, setWriting] = useState(false);
  const [correction, setCorrection] = useState("");
  if (writing)
    return (
      <form
        className={forms.form}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => answerClaim({ claimKey, claim, verdict: "corrected", correction }));
        }}
      >
        <TextArea label="What’s true instead?" rows={2} autoFocus value={correction} onChange={(e) => setCorrection(e.target.value)} />
        <FormError>{error}</FormError>
        <div className={forms.actions}>
          <Button type="submit" disabled={busy}>
            Save
          </Button>
          <Button variant="quiet" onClick={() => setWriting(false)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  return (
    <div className={forms.actions}>
      <button type="button" className={forms.textButton} disabled={busy} aria-label={`That’s not me: ${claim}`} onClick={() => run(() => answerClaim({ claimKey, claim, verdict: "dismissed" }))}>
        That’s not me
      </button>
      <button type="button" className={forms.textButton} aria-label={`Correct: ${claim}`} onClick={() => setWriting(true)}>
        Correct it
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}

export function UndoAnswer({ claimKey }: { claimKey: string }) {
  const { busy, error, run } = useAct();
  return (
    <div>
      <button type="button" className={forms.textButton} disabled={busy} onClick={() => run(() => undoAnswer(claimKey))}>
        Undo
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}
