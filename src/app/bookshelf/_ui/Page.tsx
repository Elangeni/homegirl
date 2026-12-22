import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./Page.module.css";

/** A page's title and one line about it, with its main action beside them. */
export function ShelfHeader({ title, lede, action }: { title: string; lede?: ReactNode; action?: ReactNode }) {
  return (
    <header className={styles.header}>
      <div>
        <h1 className={styles.title}>{title}</h1>
        {lede ? <p className={styles.lede}>{lede}</p> : null}
      </div>
      {action ? <div className={styles.action}>{action}</div> : null}
    </header>
  );
}

export function Section({ title, link, children, id }: { title: string; link?: { href: string; label: string }; children: ReactNode; id?: string }) {
  return (
    <section className={styles.section} id={id} aria-label={title}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>{title}</h2>
        {link ? (
          <Link href={link.href} className={styles.sectionLink}>
            {link.label}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Nothing here yet, and what would put something here. */
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <svg className={styles.emptyArt} viewBox="0 0 160 70" aria-hidden="true">
        <path d="M8 62h144" />
        <rect x="24" y="18" width="13" height="44" rx="2" />
        <rect x="37" y="26" width="10" height="36" rx="2" />
        <rect x="51" y="21" width="13" height="42" rx="2" transform="rotate(-13 57 62)" />
        <path d="M112 62c-3-13 3-22 10-24M122 38c-9-2-13-9-12-16 8 0 13 6 12 16zM122 44c1-9 7-13 14-13 0 8-6 13-14 13z" />
      </svg>
      <p className={styles.emptyTitle}>{title}</p>
      {children ? <p className={styles.emptyText}>{children}</p> : null}
      {action ? <div className={styles.emptyAction}>{action}</div> : null}
    </div>
  );
}

/** Covers on their way: the shape of the shelf, before the books. */
export function Loading({ books = 6 }: { books?: number }) {
  return (
    <div role="status" className={styles.loading}>
      <span className="visually-hidden">Fetching your books…</span>
      {Array.from({ length: books }, (_, i) => (
        <span key={i} className={styles.ghost} aria-hidden="true" />
      ))}
    </div>
  );
}
