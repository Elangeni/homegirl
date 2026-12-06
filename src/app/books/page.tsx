import type { Metadata } from "next";
import { Suspense } from "react";
import { readCounts } from "@/lib/books/server";
import { PageContent } from "@/ui/PageContent";
import { SystemBar } from "@/ui/SystemBar";
import { BookCounter } from "./BookCounter";
import styles from "./books.module.css";

export const metadata: Metadata = { title: "Book Counter" };

async function Counter() {
  return <BookCounter counts={await readCounts()} />;
}

// A tally of books finished this year: one number, one button. Nothing else.
export default function BookCounterPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <h1 className="visually-hidden">Book Counter</h1>
        <Suspense fallback={<div className={styles.placeholder} />}>
          <Counter />
        </Suspense>
      </PageContent>
    </>
  );
}
