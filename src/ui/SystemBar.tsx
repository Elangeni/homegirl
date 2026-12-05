import Link from "next/link";
import styles from "./SystemBar.module.css";

/** The Homegirl header: just the wordmark, which always returns to the home screen. */
export function SystemBar() {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link href="/" className={styles.wordmark} aria-label="homegirl. home screen">
          <span className={styles.tab} aria-hidden="true" />
          <span className={styles.brand}>homegirl.</span>
        </Link>
      </div>
    </header>
  );
}
