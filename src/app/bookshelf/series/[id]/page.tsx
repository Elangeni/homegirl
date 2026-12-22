import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { stars } from "@/lib/bookshelf/insights";
import { INSTALLMENT_KINDS, formatDate, labelOf } from "@/lib/bookshelf/model";
import { SERIES_STATUSES, viewSeries, type Installment, type InstallmentState } from "@/lib/bookshelf/series";
import { readSeries, readShelf, todayHere } from "@/lib/bookshelf/server";
import { BackLink } from "@/ui/BackLink";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "../../_ui/Cover";
import { Loading, Section } from "../../_ui/Page";
import { EntryButton } from "../../_ui/records";
import { Rating } from "../../_ui/StarRow";
import { StatusMenu } from "../../_ui/StatusMenu";
import styles from "../series.module.css";
import { FindInstallments, SeriesButton } from "../SeriesForm";

export async function generateMetadata({ params }: PageProps<"/bookshelf/series/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: (await readSeries()).find((s) => s.id === id)?.name ?? "Series" };
}

const SAID: Record<InstallmentState, string> = { finished: "Finished", reading: "Reading now", paused: "Paused", dnf: "Put down", unread: "Not read yet", upcoming: "Not out yet" };

async function OneSeries({ params }: Pick<PageProps<"/bookshelf/series/[id]">, "params">) {
  const { id } = await params;
  const [all, shelf, today] = await Promise.all([readSeries(), readShelf(), todayHere()]);
  const series = all.find((s) => s.id === id);
  if (!series) notFound();
  const v = viewSeries(series, new Map(shelf.map((b) => [b.id, b])), today);
  const options = [...shelf].sort((a, b) => a.title.localeCompare(b.title)).map((b) => ({ value: b.id, label: `${b.title}${b.authors[0] ? `, ${b.authors[0]}` : ""}` }));
  const up = v.current ?? v.next;

  const line = (i: Installment) => (
    <li key={i.id} className={styles.installment} data-next={up?.id === i.id || undefined}>
      <span className={styles.number}>{i.number ?? ""}</span>
      <span className={styles.small}>
        <Cover book={i.book ?? { id: i.id, title: i.label, authors: v.authors, cover: null }} />
      </span>
      <div>
        {i.book ? (
          <Link href={`/bookshelf/books/${i.book.id}`} className={styles.name}>
            {i.label}
          </Link>
        ) : (
          <span className={styles.name}>{i.label}</span>
        )}
        <p className={styles.quiet}>
          {[
            i.kind === "main" ? "" : labelOf(INSTALLMENT_KINDS, i.kind),
            SAID[i.state],
            i.releaseDate ? `${i.state === "upcoming" ? "Expected" : "Released"} ${formatDate(i.releaseDate)}` : "",
            i.book ? "" : "Not on your shelf",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <Rating value={i.rating} />
      </div>
      <div className={styles.lineActions}>
        {i.book ? <StatusMenu book={i.book} /> : null}
        <EntryButton seriesId={series.id} entry={i} books={options} label={`Edit ${i.label} in this series`}>
          Edit
        </EntryButton>
      </div>
    </li>
  );

  return (
    <>
      <header className={styles.header}>
        {series.cover ? (
          <span className={styles.big}>
            <Cover book={{ id: series.id, title: series.name, authors: v.authors, cover: series.cover }} alt={`Cover for ${series.name}`} eager />
          </span>
        ) : null}
        <div>
          <h1 className={styles.title}>{series.name}</h1>
          {v.authors.length ? <p>by {v.authors.join(", ")}</p> : null}
          <p className={styles.summary}>
            <strong>{labelOf(SERIES_STATUSES, v.status)}</strong>
            {v.released ? `. ${v.finished} of ${v.released} main installments read` : ""}
            {v.rated ? `, averaging ${stars(v.averageRating)} stars across ${v.rated} rated` : ""}.
          </p>
          <p className={styles.quiet}>
            {{ unknown: "Whether the series is finished isn’t recorded, so you’ll be shown as caught up rather than completed.", ongoing: "Still being published.", complete: "The series is complete.", hiatus: "On hiatus." }[series.publication]}
          </p>
          {up ? (
            <p className={styles.summary}>
              {v.current ? "Reading now: " : "Next up: "}
              {up.book ? <Link href={`/bookshelf/books/${up.book.id}`}>{up.label}</Link> : up.label}
            </p>
          ) : null}
          <div className={styles.lineActions}>
            <SeriesButton series={series}>Edit series</SeriesButton>
            <FindInstallments seriesId={series.id} name={series.name} />
          </div>
        </div>
      </header>
      {series.description ? <p className={styles.words}>{series.description}</p> : null}
      <Section title="In order">
        {v.installments.length ? (
          <ol className={styles.list}>
            {v.installments.map(line)}
          </ol>
        ) : (
          <p className={styles.quiet}>No installments listed yet.</p>
        )}
        <div>
          <EntryButton seriesId={series.id} books={options}>
            Add an installment
          </EntryButton>
        </div>
      </Section>
      {series.notes ? (
        <Section title="Your notes">
          <p className={styles.words}>{series.notes}</p>
        </Section>
      ) : null}
    </>
  );
}

export default function SeriesDetailPage({ params }: PageProps<"/bookshelf/series/[id]">) {
  return (
    <PageContent>
      <BackLink href="/bookshelf/series">Series</BackLink>
      <Suspense fallback={<Loading />}>
        <OneSeries params={params} />
      </Suspense>
    </PageContent>
  );
}
