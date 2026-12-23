import styles from "./Stars.module.css";

const STAR = "M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z";

/** Five stars, filled to the nearest half. The number is read out; the drawing isn't. */
export function StarRow({ value, className }: { value: number; className?: string }) {
  return (
    <span className={[styles.stars, className].filter(Boolean).join(" ")}>
      <span aria-hidden="true" className={styles.track}>
        <Five />
        <span className={styles.fill} style={{ width: `${(value / 5) * 100}%` }}>
          <Five filled />
        </span>
      </span>
    </span>
  );
}

function Five({ filled = false }: { filled?: boolean }) {
  return (
    <svg viewBox="0 0 100 20" className={filled ? styles.filled : styles.empty} preserveAspectRatio="xMinYMid meet">
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} d={STAR} transform={`translate(${i * 20} 0)`} />
      ))}
    </svg>
  );
}

export function Rating({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className={styles.rating}>
      <StarRow value={value} />
      <span className="visually-hidden">{`My rating: ${value} of 5`}</span>
    </span>
  );
}
