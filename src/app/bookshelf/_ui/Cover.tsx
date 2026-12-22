import styles from "./Cover.module.css";

export type CoverBook = { id: string; title: string; authors: string[]; cover: string | null };

/** The same cloth for the same book, every time. */
const cloth = (id: string) => ([...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 6) + 1;

/**
 * A book's cover, or a plain cloth binding with its title when there isn't one.
 * Decorative by default, because the title is written beside it.
 */
export function Cover({ book, alt = "", eager = false, className }: { book: CoverBook; alt?: string; eager?: boolean; className?: string }) {
  const box = [styles.cover, className].filter(Boolean).join(" ");
  if (book.cover)
    return (
      <span className={box}>
        {/* Private images behind the session: the optimizer can't fetch them. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={book.cover} alt={alt} className={styles.image} loading={eager ? "eager" : "lazy"} decoding="async" />
      </span>
    );
  return (
    <span className={`${box} ${styles.cloth}`} style={{ backgroundColor: `var(--cloth-${cloth(book.id)})` }} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
      <span className={styles.clothTitle}>{book.title}</span>
      {book.authors[0] ? <span className={styles.clothAuthor}>{book.authors[0]}</span> : null}
    </span>
  );
}
