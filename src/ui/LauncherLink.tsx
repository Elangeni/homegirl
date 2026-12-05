import Link from "next/link";
import styles from "./LauncherLink.module.css";

/** The app switcher entry in the system bar. */
export function LauncherLink() {
  return (
    <Link href="/" className={styles.link}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/launcher.svg" width={18} height={18} alt="" />
      <span className={styles.label}>App launcher</span>
    </Link>
  );
}
