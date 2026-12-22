"use client";

import { useId, useState, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { formatDate, isDay, isPartialDate, localToday, nameKey } from "@/lib/bookshelf/model";
import { TextField } from "@/ui/TextField";
import styles from "./fields.module.css";

type Option = { value: string; label: string };

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={htmlFor}>
        {label} {hint ? <span className={styles.hint}>{hint}</span> : null}
      </label>
      {children}
    </div>
  );
}

export function TextArea({ label, hint, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: ReactNode }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <textarea id={id} rows={4} className={styles.input} {...rest} />
    </Field>
  );
}

/** blank: what choosing nothing is called. Leave it out when a choice is required. */
export function Select({ label, hint, options, blank, onChange, ...rest }: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & { label: string; hint?: ReactNode; options: readonly Option[]; blank?: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <select id={id} className={styles.input} onChange={(e) => onChange(e.target.value)} {...rest}>
        {blank === undefined ? null : <option value="">{blank}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: string }) {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <span className={styles.checkHint}>{hint}</span> : null}
      </span>
    </label>
  );
}

export function Radios({ label, name, value, options, onChange }: { label: string; name?: string; value: string; options: readonly Option[]; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <fieldset className={styles.radios}>
      <legend className={styles.label}>{label}</legend>
      <div className={styles.chips}>
        {options.map((o) => (
          <label key={o.value} className={styles.chip} data-on={value === o.value || undefined}>
            <input type="radio" name={name ?? id} checked={value === o.value} onChange={() => onChange(o.value)} className="visually-hidden" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A date that may only be known to the month or year. */
export function PartialDate({ label, value, onChange, today = false }: { label: string; value: string | null; onChange: (value: string | null) => void; today?: boolean }) {
  const [vague, setVague] = useState(Boolean(value && !isDay(value)));
  const v = value ?? "";
  return (
    <div className={styles.field}>
      {vague ? (
        <TextField label={label} inputMode="numeric" placeholder="2024 or 2024-03" value={v} onChange={(e) => onChange(e.target.value || null)} aria-invalid={v !== "" && !isPartialDate(v) ? true : undefined} />
      ) : (
        <TextField label={label} type="date" value={v} onChange={(e) => onChange(e.target.value || null)} />
      )}
      <div className={styles.under}>
        {today && v !== localToday() ? (
          <button type="button" className={styles.textButton} onClick={() => (setVague(false), onChange(localToday()))}>
            Today
          </button>
        ) : null}
        <button
          type="button"
          className={styles.textButton}
          onClick={() => {
            onChange(vague ? (isDay(value) ? value : null) : value ? value.slice(0, 7) : null);
            setVague(!vague);
          }}
        >
          {vague ? "Pick an exact day" : "Only know the month or year?"}
        </button>
        {vague && isPartialDate(v) ? <span className={styles.hint}>{formatDate(v)}</span> : null}
      </div>
    </div>
  );
}

/**
 * Tags: type and press Enter, or choose a suggestion. With offer, the suggestions are
 * laid out as buttons to tap.
 */
export function Tags({ label, hint, value, onChange, suggestions = [], offer = false, placeholder }: { label: string; hint?: ReactNode; value: string[]; onChange: (value: string[]) => void; suggestions?: string[]; offer?: boolean; placeholder?: string }) {
  const id = useId();
  const [text, setText] = useState("");
  const has = (name: string) => value.some((v) => nameKey(v) === nameKey(name));
  const add = (name: string) => {
    const clean = name.replace(/\s+/g, " ").trim();
    if (clean && !has(clean)) onChange([...value, suggestions.find((s) => nameKey(s) === nameKey(clean)) ?? clean]);
    setText("");
  };
  const remove = (name: string) => onChange(value.filter((v) => v !== name));
  const loose = offer ? value.filter((v) => !suggestions.some((s) => nameKey(s) === nameKey(v))) : value;
  return (
    <div className={styles.field} role="group" aria-labelledby={`${id}-label`}>
      <label className={styles.label} id={`${id}-label`} htmlFor={id}>
        {label} {hint ? <span className={styles.hint}>{hint}</span> : null}
      </label>
      {offer && suggestions.length ? (
        <div className={styles.chips}>
          {suggestions.map((s) => (
            <button key={s} type="button" className={styles.chip} aria-pressed={has(s)} data-on={has(s) || undefined} onClick={() => (has(s) ? onChange(value.filter((v) => nameKey(v) !== nameKey(s))) : add(s))}>
              {s}
            </button>
          ))}
        </div>
      ) : null}
      {loose.length ? (
        <ul className={styles.chips} aria-label={`${label}: chosen`}>
          {loose.map((v) => (
            <li key={v} className={styles.chosen}>
              {v}
              <button type="button" aria-label={`Remove ${v}`} onClick={() => remove(v)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        id={id}
        className={styles.input}
        value={text}
        list={`${id}-list`}
        placeholder={placeholder ?? (offer ? "Add your own" : "Type and press Enter")}
        autoComplete="off"
        onChange={(e) => {
          const v = e.target.value;
          // Choosing from the list fills the whole name at once.
          const picked = (e.nativeEvent as InputEvent).inputType === "insertReplacementText" || !(e.nativeEvent as InputEvent).inputType;
          if (v.endsWith(",")) add(v.slice(0, -1));
          else if (picked && suggestions.includes(v)) add(v);
          else setText(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim()) {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && loose.length) remove(loose[loose.length - 1]);
        }}
        onBlur={() => text.trim() && add(text)}
      />
      <datalist id={`${id}-list`}>
        {suggestions.filter((s) => !has(s)).slice(0, 300).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className={styles.error}>
      {children}
    </p>
  ) : null;
}

/** A number typed as text, or null when blank. */
export const num = (value: string): number | null => (value.trim() === "" || !Number.isFinite(Number(value)) ? null : Number(value));
