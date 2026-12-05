import type { Metadata } from "next";
import Link from "next/link";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { GoalForm } from "./GoalForm";
import styles from "../../page.module.css";

export const metadata: Metadata = { title: "New shopping goal" };

export default function NewGoalPage() {
  return (
    <>
      <SystemBar current="projects" />
      <PageContent className={styles.page}>
        <Link href="/projects" className={styles.link}>
          ← All projects
        </Link>
        <PageHeader eyebrow="Project Studio" title="A shopping goal." />
        <p className={styles.muted}>
          A goal counts finished projects from a fixed list. It never blocks a purchase, and projects you add later don’t
          change it. Earlier goals and their history stay.
        </p>
        <GoalForm />
      </PageContent>
    </>
  );
}
