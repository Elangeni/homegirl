"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./Celebration.module.css";

/** What happened, in words the card shows. Kept apart from the XP rules on purpose. */
export type CelebrationMoment =
  | { kind: "xp"; amount: number; label: string; windowName: string | null; fulfilled: number; total: number }
  | { kind: "window"; windowName: string | null; bonus: number; earned: number; balance: number }
  | { kind: "treat"; title: string; linkUrl: string | null };

const EVENT = "homegirl:celebrate";

/** Shows a celebration on whatever page has <Celebrations /> mounted. */
export function celebrate(moment: CelebrationMoment) {
  window.dispatchEvent(new CustomEvent<CelebrationMoment>(EVENT, { detail: moment }));
}

const COLORS = ["var(--coral)", "var(--seafoam)", "var(--blush)", "var(--charcoal)", "var(--coral)", "var(--seafoam)"];

type Piece = { id: number; left: number; drift: number; spin: number; delay: number; duration: number; color: string; size: number; round: boolean };

/** Deterministic-enough scatter without Math.random in render: seeded per burst. */
function pieces(count: number, seed: number, spread: { from: number; to: number }, slow: boolean): Piece[] {
  let x = seed % 2147483647 || 1;
  const rand = () => ((x = (x * 48271) % 2147483647) / 2147483647);
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    left: spread.from + rand() * (spread.to - spread.from),
    drift: (rand() - 0.5) * (slow ? 30 : 22),
    spin: (rand() - 0.5) * 1080,
    delay: rand() * (slow ? 1.2 : 0.25),
    duration: (slow ? 2.6 : 1.3) + rand() * (slow ? 1.6 : 0.6),
    color: COLORS[i % COLORS.length],
    size: 6 + rand() * (slow ? 8 : 5),
    round: rand() > 0.6,
  }));
}

function Confetti({ burst, big }: { burst: number; big: boolean }) {
  const goal = big;
  const list = pieces(goal ? 140 : 32, burst, goal ? { from: 0, to: 100 } : { from: 30, to: 70 }, goal);
  return (
    <div className={`${styles.confetti} ${goal ? styles.rain : styles.pop}`} aria-hidden="true">
      {list.map((p) => (
        <span
          key={p.id}
          className={styles.piece}
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.round ? p.size : p.size * 0.45,
              borderRadius: p.round ? "50%" : 1,
              background: p.color,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              "--drift": `${p.drift}vw`,
              "--spin": `${p.spin}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/**
 * Listens for celebrations. Earning XP gets a small burst and a note that fades on its
 * own; finishing a window or redeeming a treat gets confetti across the screen and a
 * card to dismiss. Reduced motion keeps the words and drops the confetti. Nothing is
 * recorded.
 */
export function Celebrations() {
  const [moment, setMoment] = useState<(CelebrationMoment & { burst: number; motion: boolean }) | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback(() => setMoment(null), []);

  useEffect(() => {
    // Reduced motion is checked at the moment itself, so a change in settings applies next time.
    const onCelebrate = (e: Event) =>
      setMoment({
        ...(e as CustomEvent<CelebrationMoment>).detail,
        burst: Date.now(),
        motion: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
    window.addEventListener(EVENT, onCelebrate);
    return () => window.removeEventListener(EVENT, onCelebrate);
  }, []);

  useEffect(() => {
    if (!moment) return;
    if (moment.kind !== "xp") {
      closeRef.current?.focus();
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }
    const timer = setTimeout(dismiss, 6000);
    return () => clearTimeout(timer);
  }, [moment, dismiss]);

  if (!moment) return null;

  if (moment.kind !== "xp") {
    const treat = moment.kind === "treat";
    return (
      <div className={styles.overlay}>
        {moment.motion ? <Confetti burst={moment.burst} big /> : null}
        <section
          className={`${styles.card} ${treat ? styles.treatCard : ""}`}
          role="alertdialog"
          aria-labelledby="celebration-title"
          aria-describedby="celebration-body"
        >
          <p className={styles.kicker}>{treat ? "Treat unlocked" : "Window complete"}</p>
          <h2 id="celebration-title" className={styles.title}>
            {treat ? "It’s yours." : "All done."}
          </h2>
          {treat ? (
            <p id="celebration-body" className={styles.body}>
              Enjoy “{moment.title}”. You’ve earned it, one finished project at a time.
            </p>
          ) : (
            <p id="celebration-body" className={styles.body}>
              Every project in {moment.windowName ? `“${moment.windowName}”` : "this window"} is finished.{" "}
              <span className={styles.coin}>+{moment.bonus} XP</span> bonus, {moment.earned} XP from this window in all. You have{" "}
              {moment.balance} XP to spend.
            </p>
          )}
          <div className={styles.cardActions}>
            {treat && moment.linkUrl ? (
              <a className={styles.button} href={moment.linkUrl} target="_blank" rel="noopener noreferrer">
                Open the product page
              </a>
            ) : null}
            {!treat ? (
              <Link className={styles.button} href="/shop" onClick={dismiss}>
                Visit the Whimsy Shop
              </Link>
            ) : null}
            <button ref={closeRef} type="button" className={styles.quietButton} onClick={dismiss}>
              Lovely
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <>
      {moment.motion ? <Confetti burst={moment.burst} big={false} /> : null}
      <div className={styles.toast} role="status">
        <p className={styles.toastTitle}>
          <span className={styles.coin}>+{moment.amount} XP</span>
        </p>
        <p className={styles.toastBody}>
          {moment.label}
          {moment.total ? ` · ${moment.fulfilled} of ${moment.total} completed${moment.windowName ? ` in “${moment.windowName}”` : ""}` : ""}
        </p>
        <button type="button" className={styles.toastClose} onClick={dismiss} aria-label="Dismiss">
          ×
        </button>
      </div>
    </>
  );
}
