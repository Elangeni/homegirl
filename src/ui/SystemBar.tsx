import Link from "next/link";
import { AppSwitcher } from "./AppSwitcher";
import styles from "./SystemBar.module.css";

/** The Homegirl header: the wordmark, which returns to the home screen, and the app switcher. */
export function SystemBar() {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link href="/" className={styles.wordmark} aria-label="homegirl. home screen">
          <span className={styles.tab} aria-hidden="true" />
          <span className={styles.brand}>homegirl.</span>
        </Link>
        <AppSwitcher />
      </div>
    </header>
  );
}
