"use client";

import Link from "next/link";
import { useState } from "react";
import type { View } from "@/lib/bookshelf/browse";
import { formatDate, latestRating, sortReadings, type ShelfBook } from "@/lib/bookshelf/model";
import { Button } from "@/ui/Button";
import { bulkTag, deleteBooks } from "../actions";
import { Confirm } from "../_ui/Confirm";
import { Cover } from "../_ui/Cover";
import { FormError, Select, Tags } from "../_ui/fields";
import forms from "../_ui/forms.module.css";
import { Shelf } from "../_ui/Shelf";
import { Rating } from "../_ui/StarRow";
import { StatusMenu } from "../_ui/StatusMenu";
import { useAct } from "../_ui/useAct";
import styles from "./library.module.css";

const KINDS = [
  { value: "genre", label: "Genre" },
  { value: "subgenre", label: "Subgenre" },
  { value: "trope", label: "Trope or theme" },
  { value: "mood", label: "Mood" },
];

/** The books found, as covers or a table, with a mode for tagging several at once. */
export function BookList({ books, view }: { books: ShelfBook[]; view: View }) {
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const chosen = books.filter((b) => picked.has(b.id));

  return (
    <div className={styles.found}>
      <div className={styles.pickRow}>
        <button
          type="button"
          className={forms.textButton}
          aria-expanded={picking}
          onClick={() => {
            setPicking(!picking);
            setPicked(new Set());
          }}
        >
          {picking ? "Done choosing" : "Choose several"}
        </button>
        {picking ? (
          <button type="button" className={forms.textButton} onClick={() => setPicked(chosen.length === books.length ? new Set() : new Set(books.map((b) => b.id)))}>
            {chosen.length === books.length ? "Choose none" : "Choose all on this page"}
          </button>
        ) : null}
      </div>
      {picking ? <BulkBar ids={chosen.map((b) => b.id)} done={() => setPicked(new Set())} /> : null}

      {picking ? (
        <ul className={styles.pickGrid} aria-label="Books to choose from">
          {books.map((b) => (
            <li key={b.id}>
              <label className={styles.pick} data-on={picked.has(b.id) || undefined}>
                <input type="checkbox" checked={picked.has(b.id)} onChange={() => toggle(b.id)} />
                <Cover book={b} />
                <span className={styles.pickTitle}>{b.title}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : view === "table" ? (
        <Table books={books} />
      ) : (
        <Shelf label="Books" eager={8} books={books.map((b) => ({ ...b, rating: latestRating(b) }))} />
      )}
    </div>
  );
}

function BulkBar({ ids, done }: { ids: string[]; done: () => void }) {
  const [kind, setKind] = useState("genre");
  const [names, setNames] = useState<string[]>([]);
  const [said, setSaid] = useState("");
  const { busy, error, run } = useAct();
  const tag = (way: "add" | "remove") =>
    run(
      () => bulkTag({ ids, kind, add: way === "add" ? names : [], remove: way === "remove" ? names : [] }),
      (n) => {
        setSaid(`${way === "add" ? "Added to" : "Removed from"} ${n} book${n === 1 ? "" : "s"}.`);
        setNames([]);
      },
    );
  const none = !ids.length;
  return (
    <section className={styles.bulk} aria-label="Change the chosen books">
      <p className={styles.bulkCount} role="status">
        {ids.length} chosen{said ? `. ${said}` : ""}
      </p>
      <div className={styles.bulkFields}>
        <Select label="Change" options={KINDS} value={kind} onChange={setKind} />
        <Tags label="Tags" value={names} onChange={setNames} />
      </div>
      <FormError>{error}</FormError>
      <div className={forms.actions}>
        <Button disabled={busy || none || !names.length} onClick={() => tag("add")}>
          Add to chosen
        </Button>
        <Button variant="quiet" disabled={busy || none || !names.length} onClick={() => tag("remove")}>
          Take off chosen
        </Button>
        {none ? null : (
          <Confirm
            label={`Delete ${ids.length === 1 ? "this book" : `these ${ids.length} books`}`}
            question={`Delete ${ids.length === 1 ? "this book" : `these ${ids.length} books`}, with their readings, reviews, quotes and loans? This can’t be undone.`}
            busy={busy}
            onYes={() => run(() => deleteBooks(ids), done)}
          />
        )}
      </div>
    </section>
  );
}

function Table({ books }: { books: ShelfBook[] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Cover</span>
            </th>
            <th scope="col">Book</th>
            <th scope="col">Status</th>
            <th scope="col">Rating</th>
            <th scope="col">Genre</th>
            <th scope="col">Series</th>
            <th scope="col">Last finished</th>
          </tr>
        </thead>
        <tbody>
          {books.map((b) => {
            const last = sortReadings(b.readings.filter((r) => r.status === "finished"))[0];
            const series = b.series[0];
            return (
              <tr key={b.id}>
                <td className={styles.thumb}>
                  <Cover book={b} />
                </td>
                <th scope="row">
                  <Link href={`/bookshelf/books/${b.id}`} className={styles.tableTitle}>
                    {b.title}
                  </Link>
                  <span className={styles.quiet}>{b.authors.join(", ")}</span>
                </th>
                <td>
                  <StatusMenu book={b} />
                </td>
                <td>{latestRating(b) === null ? <span className={styles.quiet}>Not rated</span> : <Rating value={latestRating(b)} />}</td>
                <td>{b.genres.join(", ")}</td>
                <td>{series ? `${series.name}${series.number === null ? "" : ` ${series.number}`}` : ""}</td>
                <td className={styles.nowrap}>{last ? formatDate(last.endedOn, { short: true }) || "No date" : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
