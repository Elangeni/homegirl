import type { Metadata } from "next";
import { Suspense } from "react";
import { listEditChoices } from "@/lib/library/pattern";
import { BackLink } from "@/ui/BackLink";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { AddPatternForm } from "./AddPatternForm";
import styles from "./new.module.css";

export const metadata: Metadata = { title: "Add pattern" };

async function Form() {
  const { designers, categories } = await listEditChoices();
  return <AddPatternForm designers={designers} categories={categories} />;
}

export default function AddPatternPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <BackLink href="/patterns">All patterns</BackLink>
        <PageHeader eyebrow="Pattern Library" title="Add a pattern." />
        <Suspense fallback={<p className={styles.hint}>Loading…</p>}>
          <Form />
        </Suspense>
      </PageContent>
    </>
  );
}
