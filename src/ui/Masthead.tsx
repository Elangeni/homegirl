import type { ReactNode } from "react";
import { Eyebrow } from "./Eyebrow";
import styles from "./Masthead.module.css";

type MastheadProps = {
  /** Left edition label, e.g. "HOMEGIRL / V1". */
  edition: string;
  /** Optional right edition label, e.g. "PERSONAL SYSTEM". */
  editionEnd?: string;
  headline: ReactNode;
  lede: ReactNode;
  /** Tighter padding for side-by-side layouts such as sign-in. */
  compact?: boolean;
  className?: string;
};

/** The deep teal block that opens a screen. */
export function Masthead({ edition, editionEnd, headline, lede, compact, className }: MastheadProps) {
  return (
    <section className={[styles.masthead, compact && styles.compact, className].filter(Boolean).join(" ")}>
      <div className={styles.edition}>
        <Eyebrow>{edition}</Eyebrow>
        {editionEnd ? <Eyebrow>{editionEnd}</Eyebrow> : null}
      </div>
      <h1 className={styles.headline}>{headline}</h1>
      <p className={styles.lede}>{lede}</p>
    </section>
  );
}
