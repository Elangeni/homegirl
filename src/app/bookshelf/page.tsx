import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { overview, percent, stars } from "@/lib/bookshelf/insights";
import { dateSpan, formatDate, formatTime, latestRating, openReading, relativeDay, sortReadings, type ShelfBook } from "@/lib/bookshelf/model";
import { sortBooks } from "@/lib/bookshelf/browse";
import { activeSeries, viewSeries } from "@/lib/bookshelf/series";
import { readClubs, readHolds, readSeries, readShelf, todayHere } from "@/lib/bookshelf/server";
import { ButtonLink } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "./_ui/Cover";
import { ClaimHold, LoanActions } from "./_ui/Loans";
import { Empty, Loading, Section, ShelfHeader } from "./_ui/Page";
import { Shelf } from "./_ui/Shelf";
import { StatusMenu } from "./_ui/StatusMenu";
import styles from "./overview.module.css";

type Coming = { key: string; on: string; what: string; book?: ShelfBook; href: string; action?: ReactNode };

function progress(b: ShelfBook): string {
  const r = openReading(b);
  const where = r?.progress == null ? "" : r.progressUnit === "percent" ? `${r.progress}% in` : `Page ${r.progress}`;
  return [r?.status === "paused" ? "Paused" : "", where, r?.startedOn ? `Since ${formatDate(r.startedOn, { short: true })}` : ""].filter(Boolean).join(" · ");
}

/** Name, bar and number. The bar only repeats the number, so it's hidden from screen readers. */
function Tally({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div>
      <h3 className={styles.tallyTitle}>{title}</h3>
      <dl className={styles.tally}>
        {rows.map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>
              <span className={styles.track} aria-hidden="true">
                <i style={{ width: `${(r.count / max) * 100}%` }} />
              </span>
              {r.count}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The year at a glance, after the overview page of the owner's own tracker. */
function Glance({ of: g }: { of: ReturnType<typeof overview> }) {
  const facts: [string, string][] = [
    ["Finished once begun", percent(g.completion)],
    ["Top rated genre", g.topGenre ? `${g.topGenre.name}, ${stars(g.topGenre.average)}` : "Too few ratings to say"],
    ["Rated five stars", percent(g.fiveStar)],
  ];
  return (
    <Section title={`${g.year} at a glance`} link={{ href: `/bookshelf/insights?year=${g.year}`, label: "Insights" }}>
      <dl className={styles.stats}>
        {[
          [g.total, g.total === 1 ? "book" : "books"],
          [g.finished, "finished"],
          [g.open, "reading"],
          [g.dnf, "put down"],
          [stars(g.average), "average rating"],
        ].map(([value, label]) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      <div className={styles.tallies}>
        {g.subgenres.length ? <Tally title="Top subgenres" rows={g.subgenres.map((s) => ({ label: s.name, count: s.count }))} /> : null}
        {g.rated ? <Tally title="Ratings" rows={g.bands.map((b) => ({ label: `${b.label} ★`, count: b.count }))} /> : null}
        <div>
          <h3 className={styles.tallyTitle}>What stands out</h3>
          <dl className={styles.facts}>
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Section>
  );
}

async function Overview() {
  const [books, holds, clubs, series, today] = await Promise.all([readShelf(), readHolds(), readClubs(), readSeries(), todayHere()]);
  if (!books.length)
    return (
      <Empty
        title="A shelf of your own."
        action={
          <>
            <ButtonLink href="/bookshelf/add">Add your first book</ButtonLink>
            <ButtonLink href="/bookshelf/data" variant="quiet">
              Bring in a spreadsheet
            </ButtonLink>
          </>
        }
      >
        Start with whatever you’re reading now, or bring your reading tracker over in one go. Nothing here asks you to keep up.
      </Empty>
    );

  const byId = new Map(books.map((b) => [b.id, b]));
  const reading = books
    .filter((b) => openReading(b))
    .sort((a, b) => Number(openReading(a)!.status === "paused") - Number(openReading(b)!.status === "paused") || (openReading(b)!.startedOn ?? "").localeCompare(openReading(a)!.startedOn ?? ""));
  const next = sortBooks(books.filter((b) => b.tbr !== null), "tbr").slice(0, 5);
  const finished = books
    .flatMap((b) => {
      const r = sortReadings(b.readings.filter((x) => x.status === "finished" && x.endedOn))[0];
      return r ? [{ book: b, reading: r }] : [];
    })
    .sort((a, b) => dateSpan(b.reading.endedOn!).to.localeCompare(dateSpan(a.reading.endedOn!).to))
    .slice(0, 5);
  const active = activeSeries(series.map((s) => viewSeries(s, byId, today))).slice(0, 5);

  const coming: Coming[] = [
    ...books.flatMap((b) =>
      b.access
        .filter((a) => a.dueOn && !a.returnedOn)
        .map((a) => ({ key: a.id, on: a.dueOn!, what: `Due back${a.provider ? ` to ${a.provider}` : ""}`, book: b, href: `/bookshelf/books/${b.id}`, action: <LoanActions loan={a} title={b.title} /> })),
    ),
    ...holds
      .filter((h) => h.status === "ready" && h.claimBy && byId.has(h.bookId))
      .map((h) => ({ key: h.id, on: h.claimBy!, what: `Last day to claim your hold${h.library ? ` at ${h.library}` : ""}`, book: byId.get(h.bookId), href: "/bookshelf/borrowing", action: <ClaimHold hold={h} title={byId.get(h.bookId)!.title} /> })),
    ...clubs
      .filter((c) => !c.archived)
      .flatMap((c) =>
        c.meetings
          .filter((m) => m.meetsOn >= today)
          .slice(0, 1)
          .map((m) => ({ key: m.id, on: m.meetsOn, what: `${c.name} meets${m.meetsAt ? ` at ${formatTime(m.meetsAt)}` : ""}`, book: byId.get(c.selections.find((s) => s.id === m.selectionId)?.bookId ?? ""), href: `/bookshelf/clubs/${c.id}` })),
      ),
  ].sort((a, b) => a.on.localeCompare(b.on));
  const picks = clubs.filter((c) => !c.archived).flatMap((c) => c.selections.filter((s) => s.state === "current" && byId.has(s.bookId)).map((s) => ({ club: c, book: byId.get(s.bookId)! })));

  const glance = overview(books, today.slice(0, 4));

  return (
    <>
      <Section title="Reading now">
        {reading.length ? (
          <ul className={styles.now}>
            {reading.map((b, i) => (
              <li key={b.id} className={styles.current}>
                <Link href={`/bookshelf/books/${b.id}`} tabIndex={-1} aria-hidden="true" className={styles.currentCover}>
                  <Cover book={b} eager={i < 3} />
                </Link>
                <div className={styles.currentText}>
                  <Link href={`/bookshelf/books/${b.id}`} className={styles.currentTitle}>
                    {b.title}
                  </Link>
                  <span>{b.authors.join(", ")}</span>
                  <span className={styles.quiet}>{progress(b)}</span>
                  <div className={styles.currentStatus}>
                    <StatusMenu book={b} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.quiet}>Between books. {next.length ? "Something below might be next." : <Link href="/bookshelf/discover">Pick one by its cover</Link>}</p>
        )}
      </Section>

      {glance.total ? <Glance of={glance} /> : null}

      {coming.length || picks.length ? (
        <Section title="Coming up" link={{ href: "/bookshelf/borrowing", label: "Borrowing" }}>
          <ul className={styles.coming}>
            {coming.map((c) => (
              <li key={c.key}>
                <span className={styles.date}>
                  {formatDate(c.on, { short: true }).replace(/, \d{4}$/, "")}
                  <small>{relativeDay(c.on, today)}</small>
                </span>
                <span className={styles.comingWhat}>
                  <Link href={c.href}>{c.book?.title ?? c.what}</Link>
                  <small>{c.book ? c.what : ""}</small>
                </span>
                <span className={styles.comingAction}>{c.action}</span>
              </li>
            ))}
          </ul>
          {picks.map(({ club, book }) => (
            <p key={club.id} className={styles.quiet}>
              <Link href={`/bookshelf/clubs/${club.id}`}>{club.name}</Link> is reading <Link href={`/bookshelf/books/${book.id}`}>{book.title}</Link>.
            </p>
          ))}
        </Section>
      ) : null}

      {next.length ? (
        <Section title="Maybe next" link={{ href: "/bookshelf/tbr", label: "Everything you want to read" }}>
          <Shelf label="Maybe next" books={next.map((b) => ({ ...b, extra: <StatusMenu book={b} /> }))} />
        </Section>
      ) : null}

      <Link href="/bookshelf/discover" className={styles.discover}>
        <span className={styles.fan} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>
          <strong>Judge a book by its cover</strong>
          <span>No ratings, no blurbs, no reasons. Just covers, until you turn one over.</span>
        </span>
      </Link>

      {active.length ? (
        <Section title="Series underway" link={{ href: "/bookshelf/series", label: "All series" }}>
          <ul className={styles.series}>
            {active.map((v) => (
              <li key={v.series.id}>
                <Link href={`/bookshelf/series/${v.series.id}`}>{v.series.name}</Link>
                <span className={styles.quiet}>
                  {v.finished} of {v.released} read
                </span>
                <span>
                  {v.current ? `Reading ${v.current.label}` : v.next ? `Next: ${v.next.label}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {finished.length ? (
        <Section title="Recently finished" link={{ href: "/bookshelf/library?status=finished&sort=finished", label: "Everything you’ve finished" }}>
          <Shelf label="Recently finished" books={finished.map(({ book, reading: r }) => ({ ...book, rating: r.rating ?? latestRating(book), note: formatDate(r.endedOn, { short: true }) }))} />
        </Section>
      ) : null}
    </>
  );
}

export default function BookshelfPage() {
  return (
    <PageContent className={styles.page}>
      <ShelfHeader title="The Bookshelf" action={<ButtonLink href="/bookshelf/add">Add a book</ButtonLink>} />
      <Suspense fallback={<Loading />}>
        <Overview />
      </Suspense>
    </PageContent>
  );
}
