import type { ElementType, ReactNode } from "react";
import styles from "./Eyebrow.module.css";

type EyebrowProps = {
  children: ReactNode;
  tone?: "action" | "soft" | "muted" | "inherit";
  as?: ElementType;
  className?: string;
  id?: string;
};

/** Small uppercase label (Homegirl/micro), e.g. "01 / APPLICATIONS". */
export function Eyebrow({ children, tone = "inherit", as: Tag = "p", className, id }: EyebrowProps) {
  return <Tag id={id} className={[styles.eyebrow, styles[tone], className].filter(Boolean).join(" ")}>{children}</Tag>;
}
