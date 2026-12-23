"use client";

import { useId } from "react";
import { StarRow } from "./StarRow";
import styles from "./Stars.module.css";

const STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

type Props = {
  value: number | null;
  onChange: (value: number | null) => void;
  label?: string;
  /** The lowest rating there is: half a star, or a whole one. */
  min?: 0.5 | 1;
};

/** Half-star picker: one radio group, so arrow keys work. Choosing nothing is a fine answer. */
export function StarInput({ value, onChange, label = "Rating", min = 0.5 }: Props) {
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
            {STEPS.filter((r) => r >= min).map((r) => (
              // Each half star is its own target; the lowest rating takes in everything before it.
              <label key={r} className={styles.hit} style={{ flexGrow: r === min ? min * 2 : 1 }}>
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
