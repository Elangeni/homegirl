"use client";

import { useState } from "react";
import type { Hold } from "@/lib/bookshelf/data";
import { localToday, type Access } from "@/lib/bookshelf/model";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { claimHold, returnLoan, renewLoan } from "../actions";
import { FormError } from "./fields";
import forms from "./forms.module.css";
import { Sheet } from "@/ui/Sheet";
import { useAct } from "@/ui/useAct";

const later = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** What can happen to a loan: give it back, or keep it longer. */
export function LoanActions({ loan, title }: { loan: Pick<Access, "id" | "dueOn" | "returnedOn">; title: string }) {
  const { busy, error, run } = useAct();
  const [renewing, setRenewing] = useState(false);
  const [due, setDue] = useState("");
  if (loan.returnedOn)
    return (
      <button type="button" className={forms.textButton} disabled={busy} onClick={() => run(() => returnLoan(loan.id, null))}>
        Not returned after all
      </button>
    );
  return (
    <>
      <button type="button" className={forms.textButton} disabled={busy} aria-label={`Return ${title}`} onClick={() => run(() => returnLoan(loan.id, localToday()))}>
        {busy && !renewing ? "Saving…" : "Returned it"}
      </button>
      {loan.dueOn ? (
        <button
          type="button"
          className={forms.textButton}
          aria-label={`Renew ${title}`}
          onClick={() => {
            const from = loan.dueOn! > localToday() ? loan.dueOn! : localToday();
            setDue(later(from, 21));
            setRenewing(true);
          }}
        >
          Renew
        </button>
      ) : null}
      {renewing ? null : <FormError>{error}</FormError>}
      {renewing ? (
        <Sheet title="Renewed" onClose={() => setRenewing(false)}>
          <form
            className={forms.form}
            onSubmit={(e) => {
              e.preventDefault();
              run(() => renewLoan(loan.id, due), () => setRenewing(false));
            }}
          >
            <TextField label="New due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            <FormError>{error}</FormError>
            <div className={forms.actions}>
              <Button type="submit" disabled={busy || !due}>
                Save
              </Button>
              <Button variant="quiet" onClick={() => setRenewing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

/** A hold that has come in becomes a loan. */
export function ClaimHold({ hold, title }: { hold: Pick<Hold, "id">; title: string }) {
  const { busy, error, run } = useAct();
  const [open, setOpen] = useState(false);
  const [borrowed, setBorrowed] = useState("");
  const [due, setDue] = useState("");
  return (
    <>
      <button
        type="button"
        className={forms.textButton}
        aria-label={`Borrow ${title}`}
        onClick={() => {
          setBorrowed(localToday());
          setDue(later(localToday(), 21));
          setOpen(true);
        }}
      >
        I’ve borrowed it
      </button>
      {open ? (
        <Sheet title="It came in" onClose={() => setOpen(false)}>
          <form
            className={forms.form}
            onSubmit={(e) => {
              e.preventDefault();
              run(() => claimHold(hold.id, borrowed, due || null), () => setOpen(false));
            }}
          >
            <p className={forms.about}>{title} moves from your holds to your loans.</p>
            <div className={forms.pair}>
              <TextField label="Borrowed on" type="date" value={borrowed} onChange={(e) => setBorrowed(e.target.value)} />
              <TextField label="Due back (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
            <FormError>{error}</FormError>
            <div className={forms.actions}>
              <Button type="submit" disabled={busy}>
                Save as a loan
              </Button>
              <Button variant="quiet" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}
