import type { ReactNode } from "react";
import type { CommitmentWindow } from "@/lib/projects/commitments";
import { windowProgress } from "@/lib/projects/xp";
import { ButtonLink } from "@/ui/Button";
import styles from "./windows.module.css";

/**
 * A window at a glance: how many of its projects are finished, as a string of beads with
 * the bonus star at the end, and the XP earned and still to come. A named window leads
 * with its name; an unnamed one leads with its progress. Completion only: no dates, pace
 * or percentages.
 */
export function WindowPanel({ window: w, link = true, children }: { window: CommitmentWindow; link?: boolean; children?: ReactNode }) {
  const { fulfilled, total, earned, available, bonus, complete } = w.summary;
  const progress = windowProgress(fulfilled, total);
  return (
    <section className={`${styles.panel} ${complete ? styles.panelDone : ""}`} aria-labelledby={`window-${w.id}`}>
      <div className={styles.head}>
        <div>
          <p className={styles.kicker}>{complete ? "Finished window" : "Current window"}</p>
          <h2 id={`window-${w.id}`} className={styles.name}>
            {w.name ?? progress}
          </h2>
          {w.name ? <p className={styles.count}>{progress}</p> : null}
        </div>
        {link ? (
          <ButtonLink href={`/projects/windows/${w.id}`} variant="quiet">
            {complete ? "See window" : "Edit window"}
          </ButtonLink>
        ) : null}
      </div>
      <div className={styles.beads} aria-hidden="true">
        {w.commitments.map((c) => (
          <span key={c.id} className={c.earned ? styles.beadDone : styles.bead} title={c.project.name} />
        ))}
        <span className={complete ? styles.starDone : styles.star} title={`Window bonus: ${bonus} XP`}>
          ✦
        </span>
      </div>
      <p className={styles.xp}>
        <span className={styles.coin}>{earned} XP</span> earned here
        {complete ? (
          <> · bonus collected</>
        ) : (
          <>
            {" "}
            · {available} XP still to earn, including a <strong>{bonus} XP</strong> bonus for finishing them all
          </>
        )}
      </p>
      {children}
    </section>
  );
}
