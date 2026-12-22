"use client";

import { useId } from "react";
import { RATINGS } from "@/lib/bookshelf/model";
import { StarRow } from "./StarRow";
import styles from "./Stars.module.css";

/** Half-star picker: one radio group, so arrow keys work. Choosing nothing is a fine answer. */
export function StarInput({ value, onChange, label = "Rating" }: { value: number | null; onChange: (value: number | null) => void; label?: string }) {
  const name = useId();
  return (
    <fieldset className={styles.field}>
      <legend className={styles.legend}>
        {label} <span className={styles.optional}>{value === null ? "optional" : `${value} of 5`}</span>
      </legend>
      <div className={styles.inputRow}>
        <div className={styles.input}>
          <StarRow value={value ?? 0} className={styles.big} />
          <div className={styles.hits}>
            {RATINGS.map((r) => (
              <label key={r} className={styles.hit}>
                <input type="radio" name={name} value={r} checked={value === r} onChange={() => onChange(r)} />
                <span className="visually-hidden">{r === 1 ? "1 star" : `${r} stars`}</span>
              </label>
            ))}
          </div>
        </div>
        {value !== null ? (
          <button type="button" className={styles.clear} onClick={() => onChange(null)}>
            Clear
          </button>
        ) : null}
      </div>
    </fieldset>
  );
}
