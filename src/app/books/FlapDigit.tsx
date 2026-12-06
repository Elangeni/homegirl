"use client";

import { useState } from "react";
import styles from "./books.module.css";

/**
 * One split-flap card. When its value changes, the old top half falls away and the
 * new bottom half drops into place, like a flip clock. The moving halves come to rest
 * covering the static ones, so nothing needs cleaning up afterwards.
 */
export function FlapDigit({ value }: { value: string }) {
  const [flap, setFlap] = useState({ shown: value, previous: value, turn: 0 });
  if (value !== flap.shown) setFlap({ shown: value, previous: flap.shown, turn: flap.turn + 1 });

  const { shown, previous, turn } = flap;
  return (
    <span className={styles.card} aria-hidden="true">
      <span className={`${styles.half} ${styles.top}`}>
        <span className={styles.glyph}>{shown}</span>
      </span>
      <span className={`${styles.half} ${styles.bottom}`}>
        <span className={styles.glyph}>{turn ? previous : shown}</span>
      </span>
      {turn ? (
        <span key={turn} className={styles.flaps}>
          <span className={`${styles.half} ${styles.top} ${styles.fallTop}`}>
            <span className={styles.glyph}>{previous}</span>
          </span>
          <span className={`${styles.half} ${styles.bottom} ${styles.riseBottom}`}>
            <span className={styles.glyph}>{shown}</span>
          </span>
        </span>
      ) : null}
      <span className={styles.hinge} />
    </span>
  );
}
