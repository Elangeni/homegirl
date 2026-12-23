import Link from "next/link";
import type { ReactNode } from "react";
import { Cover, type CoverBook } from "./Cover";
import styles from "./Shelf.module.css";
import { Rating } from "@/ui/StarRow";

export type ShelfItem = CoverBook & { rating?: number | null; note?: ReactNode; extra?: ReactNode };

/** Covers standing on a shelf, each with its title beneath. The covers are the way in. */
export function Shelf({ books, label, size = "regular", eager = 0 }: { books: ShelfItem[]; label: string; size?: "regular" | "large"; eager?: number }) {
  return (
    <ul className={`${styles.shelf} ${styles[size]}`} aria-label={label}>
      {books.map((b, i) => (
        <li key={b.id} className={styles.item}>
          <Link href={`/bookshelf/books/${b.id}`} className={styles.stand} tabIndex={-1} aria-hidden="true">
            <Cover book={b} eager={i < eager} />
          </Link>
          <div className={styles.caption}>
            <Link href={`/bookshelf/books/${b.id}`} className={styles.title}>
              {b.title}
            </Link>
            {b.authors.length ? <span className={styles.author}>{b.authors.join(", ")}</span> : null}
            <Rating value={b.rating ?? null} />
            {b.note ? <span className={styles.author}>{b.note}</span> : null}
            {b.extra}
          </div>
        </li>
      ))}
    </ul>
  );
}
