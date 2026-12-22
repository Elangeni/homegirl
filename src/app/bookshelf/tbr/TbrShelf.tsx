"use client";

import Link from "next/link";
import { useState } from "react";
import { pickRandom, type BrowseState, type Facet } from "@/lib/bookshelf/browse";
import { localToday, type ShelfBook } from "@/lib/bookshelf/model";
import { Button } from "@/ui/Button";
import { changeState, orderTbr } from "../actions";
import { Cover } from "../_ui/Cover";
import { FormError } from "../_ui/fields";
import { Filters } from "../_ui/Filters";
import forms from "../_ui/forms.module.css";
import { Sheet } from "../_ui/Sheet";
import { Shelf } from "../_ui/Shelf";
import { StatusMenu } from "../_ui/StatusMenu";
import { useAct } from "../_ui/useAct";
import styles from "./tbr.module.css";

type TbrBook = ShelfBook & { available: boolean; held: boolean };

export function TbrShelf({ books, order, state, facets }: { books: TbrBook[]; order: string[]; state: BrowseState; facets: Facet[] }) {
  const [sorting, setSorting] = useState(false);
  const [picked, setPicked] = useState<TbrBook | null>(null);
  const filtered = Object.keys(state.filters).length > 0;
  const surprise = () => setPicked((now) => pickRandom(books.length > 1 ? books.filter((b) => b.id !== now?.id) : books));

  return (
    <>
      <div className={styles.bar}>
        <Button onClick={surprise} disabled={!books.length}>
          {filtered ? "Pick one of these for me" : "Pick one for me"}
        </Button>
        <Filters base="/bookshelf/tbr" state={state} facets={facets} matched={books.length} />
        {order.length > 1 && !filtered ? (
          <button type="button" className={forms.textButton} aria-expanded={sorting} onClick={() => setSorting(!sorting)}>
            {sorting ? "Done rearranging" : "Rearrange"}
          </button>
        ) : null}
      </div>
      {sorting && !filtered ? (
        <Arrange books={books} />
      ) : books.length ? (
        <Shelf
          label="Books you want to read"
          eager={8}
          books={books.map((b) => ({ ...b, note: b.available ? "Ready to read now" : b.held ? "On hold" : undefined, extra: <StatusMenu book={b} /> }))}
        />
      ) : (
        <p>None of the books here match. Take a filter off to see more.</p>
      )}
      {picked ? <Picked book={picked} more={books.length > 1} another={surprise} onClose={() => setPicked(null)} /> : null}
    </>
  );
}

function Picked({ book, more, another, onClose }: { book: TbrBook; more: boolean; another: () => void; onClose: () => void }) {
  const { busy, error, run } = useAct();
  return (
    <Sheet title="How about this one?" onClose={onClose}>
      <div className={styles.picked}>
        <div className={styles.pickedCover} key={book.id}>
          <Cover book={book} eager />
        </div>
        <p className={styles.pickedTitle} role="status">
          <Link href={`/bookshelf/books/${book.id}`}>{book.title}</Link>
          <span>{book.authors.join(", ")}</span>
        </p>
        <FormError>{error}</FormError>
        <div className={forms.actions}>
          <Button disabled={busy} onClick={() => run(() => changeState(book.id, "reading", localToday(), crypto.randomUUID()), onClose)}>
            Start reading it
          </Button>
          {more ? (
            <Button variant="quiet" disabled={busy} onClick={another}>
              Pick another
            </Button>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}

/** Your own order: drag a book, or use its buttons. Saved as you go. */
function Arrange({ books }: { books: TbrBook[] }) {
  const [order, setOrder] = useState(books);
  const [dragging, setDragging] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const { error, run } = useAct();

  const save = (next: TbrBook[]) => run(() => orderTbr(next.map((b) => b.id)));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return order;
    const next = [...order];
    const [b] = next.splice(from, 1);
    next.splice(to, 0, b);
    setOrder(next);
    setSaid(`${b.title} is now number ${to + 1} of ${next.length}.`);
    return next;
  };

  return (
    <>
      <FormError>{error}</FormError>
      <p className="visually-hidden" role="status">
        {said}
      </p>
      <ol className={styles.arrange}>
        {order.map((b, i) => (
          <li
            key={b.id}
            draggable
            data-dragging={dragging === b.id || undefined}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", b.title);
              setDragging(b.id);
            }}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              if (dragging !== b.id) move(order.findIndex((x) => x.id === dragging), i);
            }}
            onDrop={(e) => e.preventDefault()}
            onDragEnd={() => {
              setDragging(null);
              save(order);
            }}
          >
            <span className={styles.grip} aria-hidden="true">
              ⠿
            </span>
            <span className={styles.tiny}>
              <Cover book={b} />
            </span>
            <span className={styles.name}>
              {b.title}
              <small>{b.authors.join(", ")}</small>
            </span>
            <span className={styles.moves}>
              <button type="button" disabled={i === 0} aria-label={`Move ${b.title} to the top`} onClick={() => save(move(i, 0))}>
                Top
              </button>
              <button type="button" disabled={i === 0} aria-label={`Move ${b.title} up`} onClick={() => save(move(i, i - 1))}>
                ↑
              </button>
              <button type="button" disabled={i === order.length - 1} aria-label={`Move ${b.title} down`} onClick={() => save(move(i, i + 1))}>
                ↓
              </button>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
