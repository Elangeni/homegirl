import styles from "./Cover.module.css";

type CoverProps = { src: string | null; name: string; size?: "thumb" | "card" };

/**
 * A pattern's cover image, or a plain placeholder. The placeholder never shows a stock
 * or generated image: in a card it says "No cover", and a thumbnail stays blank
 * because the name is right beside it.
 */
export function Cover({ src, name, size = "thumb" }: CoverProps) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`${styles.cover} ${styles[size]}`} src={src} alt={`Cover of ${name}`} loading="lazy" />;
  }
  return (
    <div className={`${styles.cover} ${styles[size]} ${styles.placeholder}`} role="img" aria-label={`No cover for ${name}`}>
      {size === "card" ? <span className={styles.label}>No cover</span> : null}
    </div>
  );
}
