"use client";

import { useEffect, useState } from "react";
import { clockText, msToNextMinute, type ClockText } from "@/lib/time/clock";
import styles from "./Clock.module.css";

/**
 * Large local time and date. Ticks on each minute with no network requests, and
 * re-reads the time on wake or tab return so a sleeping screen, midnight or a time
 * zone change never leaves it stale.
 */
export function Clock() {
  const [text, setText] = useState<ClockText | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = new Date();
      setText(clockText(now));
      timer = setTimeout(tick, msToNextMinute(now) + 50);
    };
    const resync = () => {
      clearTimeout(timer);
      tick();
    };
    tick();
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("focus", resync);
    // Catches time zone changes and clock jumps that don't fire an event.
    const guard = setInterval(() => {
      const fresh = clockText(new Date());
      setText((prev) => (prev && prev.time === fresh.time && prev.date === fresh.date ? prev : fresh));
    }, 15_000);
    return () => {
      clearTimeout(timer);
      clearInterval(guard);
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("focus", resync);
    };
  }, []);

  return (
    <div className={styles.clock}>
      <time className={styles.time} dateTime={text?.iso} suppressHydrationWarning>
        {text ? (
          <>
            {text.time}
            <span className={styles.period}>{text.period}</span>
          </>
        ) : (
          " "
        )}
      </time>
      <p className={styles.date}>{text?.date ?? " "}</p>
    </div>
  );
}
