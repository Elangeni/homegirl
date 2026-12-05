import type { ReactNode } from "react";
import styles from "./PageContent.module.css";

export function PageContent({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={[styles.content, className].filter(Boolean).join(" ")}>{children}</main>;
}
