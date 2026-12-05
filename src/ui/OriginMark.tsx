import styles from "./OriginMark.module.css";

export type OriginKind = "source" | "inferred" | "manual";

const LABEL: Record<OriginKind, string> = { source: "Sourced", inferred: "Inferred", manual: "Mine" };
const TITLE: Record<OriginKind, string> = {
  source: "Copied from a receipt, the designer's page or another source",
  inferred: "Worked out automatically; may need checking",
  manual: "Set by you; automatic updates leave it alone",
};

/** Small tag saying where a value came from. Text and shape, never color alone. */
export function OriginMark({ origin }: { origin: OriginKind }) {
  return (
    <span className={`${styles.mark} ${styles[origin]}`} title={TITLE[origin]}>
      {LABEL[origin]}
    </span>
  );
}
