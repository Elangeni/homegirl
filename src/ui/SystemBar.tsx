import Link from "next/link";
import type { ReactNode } from "react";
import { Eyebrow } from "./Eyebrow";
import styles from "./SystemBar.module.css";

type SystemBarProps = {
  /** Where you are, e.g. "PERSONAL SYSTEM  /  INDEX 01". Hidden on small screens. */
  context: string;
  /** Right-hand slot: the app launcher link, or a status label. */
  end?: ReactNode;
};

export function SystemBar({ context, end }: SystemBarProps) {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link href="/" className={styles.wordmark} aria-label="homegirl. — app launcher">
          <span className={styles.tab} aria-hidden="true" />
          <span className={styles.brand}>homegirl.</span>
        </Link>
        <Eyebrow className={styles.context} tone="soft">
          {context}
        </Eyebrow>
        {end ? <div className={styles.end}>{end}</div> : null}
      </div>
    </header>
  );
}
