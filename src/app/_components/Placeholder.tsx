import type { ReactNode } from "react";
import { Eyebrow } from "@/ui/Eyebrow";
import { LauncherLink } from "@/ui/LauncherLink";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { SystemBar } from "@/ui/SystemBar";
import styles from "./Placeholder.module.css";

type PlaceholderProps = {
  context: string;
  eyebrow: string;
  title: string;
  arrives: string;
  children?: ReactNode;
};

/** A shell destination whose content lands in a later milestone. */
export function Placeholder({ context, eyebrow, title, arrives, children }: PlaceholderProps) {
  return (
    <>
      <SystemBar context={context} end={<LauncherLink />} />
      <PageContent>
        <header className={styles.header}>
          <Eyebrow tone="action">{eyebrow}</Eyebrow>
          <h1 className={styles.title}>{title}</h1>
        </header>
        <div className={styles.body}>
          <Notice tag="Not built yet" title="Nothing here yet">
            {arrives}
          </Notice>
          {children}
        </div>
      </PageContent>
    </>
  );
}
