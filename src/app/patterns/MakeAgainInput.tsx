"use client";

import { useId } from "react";
import { MAKE_AGAIN, type MakeAgain } from "@/lib/library/review-model";
import styles from "./review.module.css";

/** Yes, maybe or no, or no answer at all. */
export function MakeAgainInput({ value, onChange }: { value: MakeAgain | null; onChange: (value: MakeAgain | null) => void }) {
  const name = useId();
  return (
    <fieldset className={styles.choice}>
      <legend className={styles.legend}>
        Would you make this pattern again? <span className={styles.optional}>optional</span>
      </legend>
      <div className={styles.options}>
        {MAKE_AGAIN.map((m) => (
          <label key={m.value} className={styles.option}>
            <input type="radio" name={name} value={m.value} checked={value === m.value} onChange={() => onChange(m.value)} />
            {m.label}
          </label>
        ))}
        {value ? (
          <button type="button" className={styles.clear} onClick={() => onChange(null)}>
            Clear
          </button>
        ) : null}
      </div>
    </fieldset>
  );
}
