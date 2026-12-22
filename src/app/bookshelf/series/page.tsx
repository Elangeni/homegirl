import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { ShelfBook } from "@/lib/bookshelf/model";
import { SERIES_STATUSES, viewSeries, type SeriesView } from "@/lib/bookshelf/series";
import { readSeries, readShelf, todayHere } from "@/lib/bookshelf/server";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "../_ui/Cover";
import { Empty, Loading, Section, ShelfHeader } from "../_ui/Page";
import styles from "./series.module.css";
import { SeriesButton } from "./SeriesForm";

export const metadata: Metadata = { title: "Series" };

/** What to read next, or why there's nothing to. */
function nextLine(v: SeriesView): string {
  if (v.current) return `Reading ${v.current.label}`;
  if (v.next) return `Next: ${v.next.label}`;
  const upcoming = v.installments.find((i) => i.state === "upcoming");
  return upcoming ? `Waiting for ${upcoming.label}` : v.released ? "Nothing left to read" : "No installments listed yet";
}

function Row({ view: v, books }: { view: SeriesView; books: Map<string, ShelfBook> }) {
  const covers = v.series.cover ? [] : v.installments.flatMap((i) => (i.bookId && books.has(i.bookId) ? [books.get(i.bookId)!] : [])).slice(0, 3);
  return (
    <li className={styles.row}>
      <span className={styles.stack} aria-hidden="true">
        {v.series.cover ? <Cover book={{ id: v.series.id, title: v.series.name, authors: v.authors, cover: v.series.cover }} /> : covers.length ? covers.map((b) => <Cover key={b.id} book={b} />) : <Cover book={{ id: v.series.id, title: v.series.name, authors: v.authors, cover: null }} />}
      </span>
      <div>
        <Link href={`/bookshelf/series/${v.series.id}`} className={styles.name}>
          {v.series.name}
        </Link>
        <p className={styles.quiet}>{v.authors.join(", ")}</p>
        <p>{nextLine(v)}</p>
      </div>
      <Progress view={v} />
    </li>
  );
}

function Progress({ view: v }: { view: SeriesView }) {
  if (!v.released) return null;
  return (
    <p className={styles.progress}>
      <span className={styles.pips} aria-hidden="true">
        {v.installments
          .filter((i) => i.kind === "main" && i.state !== "upcoming")
          .slice(0, 20)
          .map((i) => (
            <i key={i.id} data-state={i.state} />
          ))}
      </span>
      {v.finished} of {v.released} read
    </p>
  );
}

async function AllSeries() {
  const [series, shelf, today] = await Promise.all([readSeries(), readShelf(), todayHere()]);
  if (!series.length)
    return (
      <Empty title="No series yet.">
        Add a series here, or say a book is part of one when you add or edit it. Then this page keeps track of which one comes next.
      </Empty>
    );
  const books = new Map(shelf.map((b) => [b.id, b]));
  const views = series.map((s) => viewSeries(s, books, today));
  const order = ["in_progress", "caught_up", "want_to_start", "on_hold", "completed", "abandoned"];
  return order.map((status) => {
    const here = views.filter((v) => v.status === status);
    if (!here.length) return null;
    return (
      <Section key={status} title={SERIES_STATUSES.find((s) => s.value === status)!.label}>
        <ul className={styles.list}>
          {here.map((v) => (
            <Row key={v.series.id} view={v} books={books} />
          ))}
        </ul>
      </Section>
    );
  });
}

export default function SeriesPage() {
  return (
    <PageContent>
      <ShelfHeader title="Series" lede="Where you are in each one, and what comes next." action={<SeriesButton>Add a series</SeriesButton>} />
      <Suspense fallback={<Loading />}>
        <AllSeries />
      </Suspense>
    </PageContent>
  );
}
