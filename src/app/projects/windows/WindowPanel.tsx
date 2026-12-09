import Link from "next/link";
import type { CommitmentWindow } from "@/lib/projects/commitments";
import styles from "./windows.module.css";

/**
 * A window at a glance: how many commitments are finished, as a string of beads with
 * the bonus star at the end, and the XP earned and still to come. Completion only:
 * no dates, pace or percentages.
 */
export function WindowPanel({ window: w, compact = true }: { window: CommitmentWindow; compact?: boolean }) {
  const { fulfilled, total, earned, available, bonus, complete } = w.summary;
  return (
    <section className={`${styles.panel} ${complete ? styles.panelDone : ""}`} aria-labelledby={`window-${w.id}`}>
      <div className={styles.head}>
        <div>
          <p className={styles.kicker}>{complete ? "Finished window" : "Current window"}</p>
          <h2 id={`window-${w.id}`} className={styles.name}>
            {compact ? (
              <Link href={`/projects/windows/${w.id}`} className={styles.nameLink}>
                {w.title}
              </Link>
            ) : (
              w.title
            )}
          </h2>
        </div>
        <p className={styles.count}>
          <strong>{fulfilled}</strong> of {total} done
        </p>
      </div>
      <div
        className={styles.beads}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={fulfilled}
        aria-label={`${w.title}: ${fulfilled} of ${total} commitments finished`}
      >
        {w.commitments.map((c) => (
          <span key={c.id} className={c.earned ? styles.beadDone : styles.bead} title={c.project.name} />
        ))}
        <span className={complete ? styles.starDone : styles.star} title={`Window bonus: ${bonus} XP`} aria-hidden="true">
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
      {compact ? (
        <Link href={`/projects/windows/${w.id}`} className={styles.more}>
          {complete ? "See this window" : "See and change commitments"}
        </Link>
      ) : null}
    </section>
  );
}
