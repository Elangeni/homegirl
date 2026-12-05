import type { ReactNode } from "react";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import styles from "./Placeholder.module.css";

type PlaceholderProps = {
  eyebrow: string;
  title: string;
  arrives: string;
  children?: ReactNode;
};

/** A shell destination whose content lands in a later milestone. */
export function Placeholder({ eyebrow, title, arrives, children }: PlaceholderProps) {
  return (
    <>
      <SystemBar />
      <PageContent>
        <PageHeader eyebrow={eyebrow} title={title} />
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
