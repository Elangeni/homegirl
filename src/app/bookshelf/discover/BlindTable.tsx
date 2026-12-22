"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { BlindCover, Revealed } from "@/lib/bookshelf/discovery";
import { formatDate } from "@/lib/bookshelf/model";
import { Button } from "@/ui/Button";
import { addCover, drawCovers, markCover, revealCover } from "../actions";
import { Check, FormError, Radios, Select } from "../_ui/fields";
import forms from "../_ui/forms.module.css";
import { Sheet } from "../_ui/Sheet";
import { useAct } from "../_ui/useAct";
import styles from "./discover.module.css";

type Mode = "shelf" | "new";
type Choices = { genre: string[]; subgenre: string[]; mood: string[] };
const option = (name: string) => ({ value: name, label: name });

export function BlindTable({ saved: savedAtFirst, startWith, choices }: { saved: BlindCover[]; startWith: Mode; choices: Record<Mode, Choices> }) {
  const [mode, setMode] = useState<Mode>(startWith);
  const [filters, setFilters] = useState({ genre: "", subgenre: "", mood: "", again: false });
  const [covers, setCovers] = useState<BlindCover[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState(savedAtFirst);
  const [open, setOpen] = useState<BlindCover | null>(null);
  const { busy, error, run } = useAct();
  // Only the latest draw counts, if a filter changes while one is on its way.
  const turn = useRef(0);

  const draw = useCallback(
    (m: Mode, f: typeof filters) => {
      const mine = ++turn.current;
      run(
        () => drawCovers({ mode: m, ...f }),
        (hand) => {
          if (mine !== turn.current) return;
          setCovers(hand.covers);
          setNote(hand.note);
        },
      );
    },
    [run],
  );
  const first = useRef(false);
  useEffect(() => {
    if (first.current) return;
    first.current = true;
    draw(startWith, { genre: "", subgenre: "", mood: "", again: false });
  }, [draw, startWith]);

  const change = (part: Partial<typeof filters>) => {
    const next = { ...filters, ...part };
    setFilters(next);
    draw(mode, next);
  };
  const leave = (key: string) => {
    setCovers((now) => now?.filter((c) => c.key !== key) ?? null);
    setSaved((now) => now.filter((c) => c.key !== key));
  };
  const { genre, subgenre, mood } = choices[mode];

  return (
    <>
      <div className={styles.controls}>
        <Radios
          label="Where to look"
          value={mode}
          options={[
            { value: "shelf", label: "Shop my bookshelf" },
            { value: "new", label: "Discover something new" },
          ]}
          onChange={(m) => {
            const blank = { genre: "", subgenre: "", mood: "", again: filters.again };
            setMode(m as Mode);
            setFilters(blank);
            setCovers(null);
            draw(m as Mode, blank);
          }}
        />
        <details className={forms.more}>
          <summary>Narrow it down{[filters.genre, filters.subgenre, filters.mood].filter(Boolean).length ? `: ${[filters.genre, filters.subgenre, filters.mood].filter(Boolean).join(", ")}` : ""}</summary>
          <div className={styles.filters}>
            <Select label="Genre" blank="Any" options={genre.map(option)} value={filters.genre} onChange={(v) => change({ genre: v })} />
            <Select label="Subgenre" blank="Any" options={subgenre.map(option)} value={filters.subgenre} onChange={(v) => change({ subgenre: v })} />
            <Select label="Mood" blank="Any" options={mood.map(option)} value={filters.mood} onChange={(v) => change({ mood: v })} />
          </div>
          <Check label="Include books I’ve finished or turned down" checked={filters.again} onChange={(again) => change({ again })} />
        </details>
      </div>

      <FormError>{error}</FormError>
      <p className="visually-hidden" role="status">
        {busy ? "Laying out covers…" : covers ? `${covers.length} covers on the table.` : ""}
      </p>
      {covers === null ? (
        error ? null : (
          <div className={styles.table} aria-hidden="true">
            {Array.from({ length: 8 }, (_, i) => (
              <span key={i} className={styles.back} />
            ))}
          </div>
        )
      ) : covers.length ? (
        <ul className={styles.table} data-busy={busy || undefined}>
          {covers.map((c, i) => (
            <li key={c.key} style={{ animationDelay: `${i * 45}ms` }}>
              <Blind cover={c} label={`Cover ${i + 1} of ${covers.length}: turn it over`} onOpen={() => setOpen(c)} />
            </li>
          ))}
        </ul>
      ) : (
        <p>{note ?? "That’s all of them. Lay out some more?"}</p>
      )}
      <div>
        <Button variant="quiet" disabled={busy} onClick={() => draw(mode, filters)}>
          {busy ? "Laying them out…" : error ? "Try again" : "Show me different ones"}
        </Button>
      </div>

      {saved.length ? (
        <section className={styles.saved} aria-label="Saved for later">
          <h2>Saved for later</h2>
          <ul className={`${styles.table} ${styles.small}`}>
            {saved.map((c, i) => (
              <li key={c.key}>
                <Blind cover={c} label={`Saved cover ${i + 1}: turn it over`} onOpen={() => setOpen(c)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {open ? (
        <Turned
          cover={open}
          isSaved={saved.some((c) => c.key === open.key)}
          onClose={() => setOpen(null)}
          onGone={() => leave(open.key)}
          onSaved={() => {
            leave(open.key);
            setSaved((now) => [open, ...now]);
          }}
        />
      ) : null}
    </>
  );
}

function Blind({ cover, label, onOpen }: { cover: BlindCover; label: string; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <button type="button" className={styles.cover} aria-label={label} onClick={onOpen}>
      {/* eslint-disable-next-line @next/next/no-img-element -- private or third-party covers, shown as they are */}
      <img src={cover.cover} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    </button>
  );
}

/** First just the cover, larger. Its story comes only when asked for. */
function Turned({ cover, isSaved, onClose, onGone, onSaved }: { cover: BlindCover; isSaved: boolean; onClose: () => void; onGone: () => void; onSaved: () => void }) {
  const [book, setBook] = useState<Revealed | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const { busy, error, run } = useAct();
  const turnOver = () => run(() => revealCover(cover.key), setBook);
  return (
    <Sheet title={book ? book.title : "This one?"} onClose={onClose}>
      <div className={styles.turned}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cover.cover} alt={book ? `Cover of ${book.title}` : ""} referrerPolicy="no-referrer" className={styles.big} />
        {book ? (
          <div className={styles.story}>
            {book.subtitle ? <p>{book.subtitle}</p> : null}
            <p>
              {[book.authors.length ? `by ${book.authors.join(", ")}` : "", formatDate(book.published), book.pageCount ? `${book.pageCount} pages` : ""].filter(Boolean).join(" · ")}
            </p>
            <p className={styles.reason}>{book.reason}</p>
            {book.genres.length ? <p>{book.genres.join(", ")}</p> : null}
            {book.description ? <p className={styles.words}>{book.description}</p> : <p className={styles.reason}>No description available.</p>}
            {book.link ? (
              <p>
                <a href={book.link} target="_blank" rel="noopener noreferrer">
                  Where this came from
                </a>
              </p>
            ) : null}
          </div>
        ) : null}
        <FormError>{error}</FormError>
        {added ? (
          <p role="status">
            It’s on your to-read list. <Link href={`/bookshelf/books/${added}`}>Open the book</Link>
          </p>
        ) : (
          <div className={forms.actions}>
            {book ? null : (
              <Button disabled={busy} onClick={turnOver}>
                {busy ? "Turning it over…" : "Turn it over"}
              </Button>
            )}
            {book?.onTbr && book.bookId ? (
              <Link href={`/bookshelf/books/${book.bookId}`} className={styles.link}>
                Open the book
              </Link>
            ) : (
              <Button variant={book ? "primary" : "quiet"} disabled={busy} onClick={() => run(() => addCover(cover.key), (id) => (setAdded(id), onGone()))}>
                I want to read it
              </Button>
            )}
            {isSaved ? null : (
              <Button variant="quiet" disabled={busy} onClick={() => run(() => markCover(cover.key, "saved"), () => (onSaved(), onClose()))}>
                Save for later
              </Button>
            )}
            <Button variant="quiet" disabled={busy} onClick={() => run(() => markCover(cover.key, "dismissed"), () => (onGone(), onClose()))}>
              Not for me
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
