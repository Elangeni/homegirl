"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/ui/Button";
import { refreshDetails } from "../actions";
import styles from "./data.module.css";

type Book = { id: string; title: string };

/** Looks books up one at a time, only while this page is open, filling in blanks and nothing else. */
export function FillDetails({ books, coverless }: { books: Book[]; coverless: Book[] }) {
  // The list as it was when the run began; the page's own list shrinks as books are filled in.
  const [run, setRun] = useState<{ list: Book[]; at: number; filled: number; unsure: Book[]; error: string | null; going: boolean } | null>(null);
  const stop = useRef(false);

  const start = async (from?: NonNullable<typeof run>) => {
    stop.current = false;
    let now = from ? { ...from, going: true, error: null } : { list: books, at: 0, filled: 0, unsure: [] as Book[], error: null as string | null, going: true };
    setRun(now);
    while (now.at < now.list.length && !stop.current) {
      const book = now.list[now.at];
      const r = await refreshDetails(book.id).catch(() => ({ ok: false as const, error: "Couldn’t reach Homegirl. Check your connection and carry on." }));
      if (!r.ok) {
        now = { ...now, error: r.error, going: false };
        setRun(now);
        return;
      }
      now = { ...now, at: now.at + 1, filled: now.filled + (r.value.changed.length ? 1 : 0), unsure: r.value.matched ? now.unsure : [...now.unsure, book] };
      setRun(now);
    }
    setRun({ ...now, going: false });
  };

  if (!run && !books.length) return <p className={styles.quiet}>Every book has a cover, genres, a page count and a publication date.</p>;
  const done = run && run.at >= run.list.length;
  const count = `${books.length} book${books.length === 1 ? " is" : "s are"} ${done ? "still " : ""}missing a cover, genres, a page count or a date.`;
  return (
    <div className={styles.fill}>
      <p>
        {run
          ? done
            ? `Looked up ${run.list.length} book${run.list.length === 1 ? "" : "s"} and filled in ${run.filled}.`
            : `${run.at} of ${run.list.length} looked up, ${run.filled} filled in.`
          : `${count} I can look for them in Open Library, about one a second. Your ratings, notes and anything you typed are never changed.`}
      </p>
      {done ? <p>{books.length ? count : "Nothing is missing now."}</p> : null}
      {run && !done ? <progress className={styles.progress} value={run.at} max={run.list.length} aria-label="Books looked up" /> : null}
      {run?.error ? <p role="alert">{run.error}</p> : null}
      {run?.going ? (
        <Button variant="quiet" onClick={() => (stop.current = true)}>
          Pause
        </Button>
      ) : books.length || !done ? (
        <Button variant="quiet" onClick={() => start(done ? undefined : (run ?? undefined))}>
          {done ? "Look again" : run ? "Carry on" : "Look them up"}
        </Button>
      ) : null}
      {run?.unsure.length ? (
        <details className={styles.fold}>
          <summary>
            {run.unsure.length === 1 ? "One I couldn’t be sure about" : `${run.unsure.length} I couldn’t be sure about`}
          </summary>
          <p className={styles.quiet}>Open one and choose “Look up missing details” to pick the right match yourself.</p>
          <ul className={styles.plain}>
            {run.unsure.map((b) => (
              <li key={b.id}>
                <Link href={`/bookshelf/books/${b.id}`}>{b.title}</Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {coverless.length && !run?.going ? (
        <details className={styles.fold}>
          <summary>{coverless.length === 1 ? "One book has no cover" : `${coverless.length} books have no cover`}</summary>
          <p className={styles.quiet}>Open one and choose “Add a cover” to use a picture of your own.</p>
          <ul className={styles.plain}>
            {coverless.map((b) => (
              <li key={b.id}>
                <Link href={`/bookshelf/books/${b.id}`}>{b.title}</Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
