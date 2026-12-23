"use client";

import { useState, type ReactNode } from "react";
import type { RecordKind } from "@/lib/bookshelf/write";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { deleteRecord, saveRecord } from "../actions";
import { Confirm } from "@/ui/Confirm";
import { Check, FormError, PartialDate, Select, TextArea, num } from "./fields";
import styles from "./forms.module.css";
import { Sheet } from "@/ui/Sheet";
import { useAct } from "@/ui/useAct";

export type Values = Record<string, string | number | boolean | null | undefined>;
export type RecordField = {
  name: string;
  label: string;
  type?: "text" | "area" | "date" | "partial" | "time" | "number" | "url" | "select" | "check";
  options?: readonly { value: string; label: string }[];
  blank?: string;
  hint?: string;
  placeholder?: string;
  when?: (v: Values) => boolean;
};

type RecordSheetProps = {
  kind: RecordKind;
  title: string;
  fields: RecordField[];
  /** What the record holds now, or starts with. */
  initial?: Values;
  /** Values saved along with it but not shown, such as which book it belongs to. */
  fixed?: Values;
  recordId?: string;
  remove?: { label: string; question: string };
  onClose: () => void;
};

/** The one form behind every small record: a copy, a loan, a hold, a meeting, a note. */
export function RecordSheet({ kind, title, fields, initial = {}, fixed = {}, recordId, remove, onClose }: RecordSheetProps) {
  // Made when the form opens, so pressing Save twice still makes one record.
  const [id] = useState(() => recordId ?? crypto.randomUUID());
  const [v, setV] = useState<Values>(initial);
  const { busy, error, run } = useAct();
  const set = (name: string, value: Values[string]) => setV((now) => ({ ...now, [name]: value }));
  const shown = fields.filter((f) => f.when?.(v) ?? true);

  const save = () => {
    const out: Values = { ...fixed };
    for (const f of fields) {
      const value = shown.includes(f) ? v[f.name] : f.type === "check" ? false : null;
      out[f.name] = f.type === "number" ? num(String(value ?? "")) : (value ?? (f.type === "check" ? false : null));
    }
    // Leave numbers with a default to the server when they're blank.
    for (const f of fields) if (f.type === "number" && out[f.name] === null) delete out[f.name];
    run(() => saveRecord(kind, id, out), onClose);
  };

  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {shown.map((f) => {
          const text = v[f.name] == null ? "" : String(v[f.name]);
          if (f.type === "area") return <TextArea key={f.name} label={f.label} hint={f.hint} placeholder={f.placeholder} value={text} onChange={(e) => set(f.name, e.target.value)} />;
          if (f.type === "select") return <Select key={f.name} label={f.label} hint={f.hint} options={f.options ?? []} blank={f.blank} value={text} onChange={(x) => set(f.name, x)} />;
          if (f.type === "check") return <Check key={f.name} label={f.label} hint={f.hint} checked={Boolean(v[f.name])} onChange={(x) => set(f.name, x)} />;
          if (f.type === "partial") return <PartialDate key={f.name} label={f.label} value={text || null} onChange={(x) => set(f.name, x)} />;
          return (
            <TextField
              key={f.name}
              label={f.hint ? `${f.label} (${f.hint})` : f.label}
              type={f.type === "date" || f.type === "time" || f.type === "url" ? f.type : "text"}
              inputMode={f.type === "number" ? "decimal" : undefined}
              placeholder={f.placeholder}
              value={text}
              onChange={(e) => set(f.name, e.target.value)}
            />
          );
        })}
        <FormError>{error}</FormError>
        <div className={styles.actions}>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          {recordId && remove ? <Confirm {...remove} busy={busy} onYes={() => run(() => deleteRecord(kind, id), onClose)} /> : null}
        </div>
      </form>
    </Sheet>
  );
}

/** A button that opens a record's form. */
export function RecordButton({ children, look = "text", label, ...sheet }: Omit<RecordSheetProps, "onClose"> & { children: ReactNode; look?: "text" | "quiet" | "primary"; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {look === "text" ? (
        <button type="button" className={styles.textButton} aria-label={label} onClick={() => setOpen(true)}>
          {children}
        </button>
      ) : (
        <Button variant={look} aria-label={label} onClick={() => setOpen(true)}>
          {children}
        </Button>
      )}
      {open ? <RecordSheet {...sheet} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
