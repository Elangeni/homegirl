"use client";

import { useState } from "react";
import { ASPECTS, type Term, type TermKind } from "@/lib/bookshelf/model";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { addTerm, deleteTerm, editTerm } from "../actions";
import { Confirm } from "../_ui/Confirm";
import { FormError, Select } from "../_ui/fields";
import forms from "../_ui/forms.module.css";
import { Sheet } from "../_ui/Sheet";
import { useAct } from "../_ui/useAct";

const hasAspect = (kind: TermKind) => kind === "positive" || kind === "negative";

export function EditTag({ term, used }: { term: Term; used: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={forms.textButton} aria-label={`Edit ${term.name}`} onClick={() => setOpen(true)}>
        Edit
      </button>
      {open ? <TagSheet term={term} kind={term.kind} used={used} title="Edit tag" onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function AddTag({ kind, title }: { kind: TermKind; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className={forms.textButton} aria-label={`Add to ${title}`} onClick={() => setOpen(true)}>
        Add one
      </button>
      {open ? <TagSheet kind={kind} used={0} title={`Add to ${title.toLowerCase()}`} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function TagSheet({ term, kind, used, title, onClose }: { term?: Term; kind: TermKind; used: number; title: string; onClose: () => void }) {
  const [name, setName] = useState(term?.name ?? "");
  const [aspect, setAspect] = useState<string>(term?.aspect ?? "");
  const { busy, error, run } = useAct();
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className={forms.form}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => (term ? editTerm(term.id, name, aspect || null) : addTerm({ kind, name, aspect: aspect || null })), onClose);
        }}
      >
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        {hasAspect(kind) ? <Select label="Which part of a book it’s about" blank="None in particular" options={ASPECTS} value={aspect} onChange={setAspect} /> : null}
        <FormError>{error}</FormError>
        <div className={forms.actions}>
          <Button type="submit" disabled={busy}>
            Save
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          {term ? (
            <Confirm label="Delete tag" busy={busy} question={used ? `Take “${term.name}” off ${used} book${used === 1 ? "" : "s"} and delete it? The books stay.` : `Delete “${term.name}”?`} onYes={() => run(() => deleteTerm(term.id), onClose)} />
          ) : null}
        </div>
      </form>
    </Sheet>
  );
}
