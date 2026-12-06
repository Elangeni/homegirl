"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { flapDigits, localYear } from "@/lib/books/model";
import type { YearCounts } from "@/lib/books/server";
import { countBook, undoBook } from "./actions";
import { FlapDigit } from "./FlapDigit";
import styles from "./books.module.css";

const UNDO_MS = 8000;

/**
 * The counter: this year's total on split-flap cards, and a + to add one. The year is
 * this device's local year, rechecked on wake so January 1 starts again at zero.
 */
export function BookCounter({ counts }: { counts: YearCounts }) {
  const router = useRouter();
  const [year, setYear] = useState<number | null>(null);
  const [local, setLocal] = useState<YearCounts>(counts);
  const [last, setLast] = useState<{ id: string; year: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Fresh totals from the server (another device, a new year) replace what's shown.
  const [seen, setSeen] = useState(counts);
  if (counts !== seen) {
    setSeen(counts);
    setLocal(counts);
  }

  useEffect(() => {
    const check = () => {
      const y = localYear();
      setYear((prev) => (prev === y ? prev : y));
      if (!(y in counts)) router.refresh();
    };
    check();
    const timer = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [counts, router]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const count = year == null ? null : (local[year] ?? 0);

  async function add() {
    if (year == null || busy) return;
    const id = crypto.randomUUID();
    setBusy(true);
    setError(null);
    setLocal((c) => ({ ...c, [year]: (c[year] ?? 0) + 1 }));
    const result = await countBook(id, year);
    setBusy(false);
    if (!result.ok) {
      setLocal((c) => ({ ...c, [year]: Math.max(0, (c[year] ?? 1) - 1) }));
      setError(result.message);
      return;
    }
    setLocal((c) => ({ ...c, [result.year]: result.count }));
    setLast({ id, year });
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setLast(null), UNDO_MS);
  }

  async function undo() {
    if (!last) return;
    const press = last;
    setLast(null);
    clearTimeout(undoTimer.current);
    const result = await undoBook(press.id, press.year);
    if (result.ok) setLocal((c) => ({ ...c, [result.year]: result.count }));
    else setError(result.message);
  }

  const digits = flapDigits(count ?? 0);
  return (
    <section className={styles.counter} aria-labelledby="books-label">
      <p className={styles.year}>{year ?? " "}</p>
      <div className={styles.board} role="img" aria-label={count == null ? "Loading" : `${count} ${count === 1 ? "book" : "books"} read`}>
        {digits.map((d, i) => (
          <FlapDigit key={digits.length - i} value={count == null ? " " : d} />
        ))}
      </div>
      <p id="books-label" className={styles.label}>
        Books read
      </p>
      <button type="button" className={styles.plus} onClick={add} disabled={year == null || busy} aria-label="Add a book I finished">
        <span aria-hidden="true">+</span>
      </button>
      <p className={styles.after} aria-live="polite">
        {error ? (
          error
        ) : last ? (
          <button type="button" className={styles.undo} onClick={undo}>
            Undo
          </button>
        ) : (
          " "
        )}
      </p>
    </section>
  );
}
