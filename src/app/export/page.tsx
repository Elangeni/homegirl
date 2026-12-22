import type { Metadata } from "next";
import { EXPORT_TABLES } from "@/lib/export/tables";
import { BackLink } from "@/ui/BackLink";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Data export" };

const DOWNLOADS = [
  {
    what: "json",
    label: "Everything as JSON",
    detail: "One file with every table, including where each value came from.",
  },
  {
    what: "csv",
    label: "Everything as CSV",
    detail: "A zip with one spreadsheet-ready file per table.",
  },
  {
    what: "images",
    label: "Images",
    detail: "A zip of every stored pattern cover, line drawing, project photo, reward image and book cover. Pattern files aren’t stored, so they aren’t included.",
  },
] as const;

export default function ExportPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <BackLink href="/settings">Settings</BackLink>
        <PageHeader eyebrow="Settings" title="Data export." />
        <p className={styles.intro}>
          Everything Homegirl keeps is yours to take. Downloads are made when you ask and aren’t stored anywhere.
        </p>
        <ul className={styles.list}>
          {DOWNLOADS.map((d) => (
            <li key={d.what} className={styles.item}>
              <a href={`/export/download?what=${d.what}`} className={styles.link} download>
                {d.label}
              </a>
              <span className={styles.detail}>{d.detail}</span>
            </li>
          ))}
        </ul>
        <p className={styles.detail}>Tables included: {EXPORT_TABLES.map((t) => t.name).join(", ")}.</p>
      </PageContent>
    </>
  );
}
