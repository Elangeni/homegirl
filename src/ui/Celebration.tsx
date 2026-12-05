"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./Celebration.module.css";

export type CelebrationMoment = { kind: "slot" | "goal"; goalName: string; completed: number; required: number };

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

function Confetti({ burst, kind }: { burst: number; kind: "slot" | "goal" }) {
  const goal = kind === "goal";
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
 * Listens for celebrations. A goal slot gets a small burst and a note that fades on
 * its own; reaching a goal gets confetti across the screen and a card to dismiss.
 * Reduced motion keeps the words and drops the confetti. Nothing is recorded.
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
    if (moment.kind === "goal") {
      closeRef.current?.focus();
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }
    const timer = setTimeout(dismiss, 6000);
    return () => clearTimeout(timer);
  }, [moment, dismiss]);

  if (!moment) return null;
  const left = Math.max(0, moment.required - moment.completed);

  if (moment.kind === "goal") {
    return (
      <div className={styles.overlay}>
        {moment.motion ? <Confetti burst={moment.burst} kind="goal" /> : null}
        <section className={styles.card} role="alertdialog" aria-labelledby="celebration-title" aria-describedby="celebration-body">
          <p className={styles.kicker}>Goal reached</p>
          <h2 id="celebration-title" className={styles.title}>
            You did it.
          </h2>
          <p id="celebration-body" className={styles.body}>
            {moment.required} of {moment.required} done for “{moment.goalName}”. Shopping is open again.
          </p>
          <button ref={closeRef} type="button" className={styles.button} onClick={dismiss}>
            Lovely
          </button>
        </section>
      </div>
    );
  }

  return (
    <>
      {moment.motion ? <Confetti burst={moment.burst} kind="slot" /> : null}
      <div className={styles.toast} role="status">
        <p className={styles.toastTitle}>
          {left ? `${moment.completed} of ${moment.required} done` : "Another one done"}
        </p>
        <p className={styles.toastBody}>{left ? `${left} to go on “${moment.goalName}”.` : `“${moment.goalName}” is already reached.`}</p>
        <button type="button" className={styles.toastClose} onClick={dismiss} aria-label="Dismiss">
          ×
        </button>
      </div>
    </>
  );
}
