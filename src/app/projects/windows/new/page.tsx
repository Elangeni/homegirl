import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { readWindows } from "@/lib/projects/server";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { NewWindowForm } from "../NewWindowForm";
import { pickable } from "../pick";
import styles from "../windows.module.css";

export const metadata: Metadata = { title: "New window" };

async function Form() {
  const { windows, uncommitted } = await readWindows();
  const open = windows.find((w) => !w.completedAt);
  if (open) {
    return (
      <Notice title="You have a window open">
        Finish{" "}
        <Link href={`/projects/windows/${open.id}`} className={styles.link}>
          {open.name ?? "your current window"}
        </Link>{" "}
        first, or edit it to change what’s in it.
      </Notice>
    );
  }
  return <NewWindowForm projects={pickable(uncommitted)} />;
}

export default function NewWindowPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <Link href="/projects" className={styles.link}>
          ← Project Studio
        </Link>
        <PageHeader eyebrow="Project Studio" title="A new window." />
        <p>
          Choose the projects you’d like to finish next. There’s no deadline, and you can swap them whenever plans change. Each
          project earns its XP when you mark it completed, and finishing them all earns the bonus.
        </p>
        <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
          <Form />
        </Suspense>
      </PageContent>
    </>
  );
}
