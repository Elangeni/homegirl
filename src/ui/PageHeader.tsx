import { Eyebrow } from "./Eyebrow";
import styles from "./PageHeader.module.css";

/** Page eyebrow and display title, e.g. "Pattern Library" / "Your patterns." */
export function PageHeader({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <header className={styles.header}>
      <Eyebrow tone="action">{eyebrow}</Eyebrow>
      <h1 className={styles.title}>{title}</h1>
    </header>
  );
}
