import type { ReactNode } from "react";
import styles from "./RecordList.module.css";

export type RecordListItem = { key: string; title: ReactNode; meta?: ReactNode; detail?: ReactNode; media?: ReactNode };

/** Ruled list of records: optional leading media, a title line, a quiet meta line, and optional detail. */
export function RecordList({ items, label }: { items: RecordListItem[]; label: string }) {
  return (
    <ul className={styles.list} aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className={item.media ? `${styles.item} ${styles.withMedia}` : styles.item}>
          {item.media ? <div className={styles.media}>{item.media}</div> : null}
          <div className={styles.text}>
            <p className={styles.title}>{item.title}</p>
            {item.meta ? <p className={styles.meta}>{item.meta}</p> : null}
            {item.detail ? <p className={styles.detail}>{item.detail}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
