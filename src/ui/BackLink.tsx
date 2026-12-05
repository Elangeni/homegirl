import Link from "next/link";
import styles from "./BackLink.module.css";

/** A quiet "← Somewhere" link back to the page this one lives under. */
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className={styles.back}>
      <span aria-hidden="true">← </span>
      {children}
    </Link>
  );
}
