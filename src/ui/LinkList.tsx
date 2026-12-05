import Link from "next/link";
import styles from "./LinkList.module.css";

export type LinkListItem = { href: string; label: string; iconSrc: string };

/** Ruled list of destinations, each with a leading icon and an arrow. */
export function LinkList({ items, label, layout = "column" }: { items: LinkListItem[]; label: string; layout?: "column" | "row" }) {
  return (
    <ul className={`${styles.list} ${layout === "row" ? styles.row : ""}`} aria-label={label}>
      {items.map((item) => (
        <li key={item.href} className={styles.item}>
          <Link href={item.href} className={styles.link}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.iconSrc} width={18} height={18} alt="" />
            <span className={styles.label}>{item.label}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/arrow-action.svg" width={18} height={18} alt="" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
