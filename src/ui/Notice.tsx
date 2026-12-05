import type { ReactNode } from "react";
import { Eyebrow } from "./Eyebrow";
import styles from "./Notice.module.css";

type NoticeProps = {
  tone?: "attention" | "delayed" | "info";
  tag?: string;
  title: string;
  children?: ReactNode;
  role?: "status" | "alert";
};

/** Quiet system state (design system: "Library feedback states"). Text and shape, never color alone. */
export function Notice({ tone = "info", tag, title, children, role = "status" }: NoticeProps) {
  return (
    <div className={`${styles.notice} ${styles[tone]}`} role={role}>
      {tag ? <Eyebrow className={styles.tag}>{tag}</Eyebrow> : null}
      <p className={styles.title}>{title}</p>
      {children ? <p>{children}</p> : null}
    </div>
  );
}
