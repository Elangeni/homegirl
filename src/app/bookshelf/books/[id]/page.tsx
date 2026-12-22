import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import type { BookDetail } from "@/lib/bookshelf/data";
import { ACCESS_KINDS, DNF_FEELINGS, FORMATS, HOLD_STATUSES, REVISITS, STATES, formatDate, labelOf, latestRating, relativeDay, sortReadings, type Access, type Reading } from "@/lib/bookshelf/model";
import { readBook, readSubscriptions, todayHere } from "@/lib/bookshelf/server";
import { BackLink } from "@/ui/BackLink";
import { ButtonLink } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "../../_ui/Cover";
import { CoverButton } from "../../_ui/CoverButton";
import { DeleteBook } from "../../_ui/DeleteBook";
import { ClaimHold, LoanActions } from "../../_ui/Loans";
import { Loading, Section } from "../../_ui/Page";
import { AccessButton, HoldButton, QuoteButton } from "../../_ui/records";
import { Rating } from "../../_ui/StarRow";
import { StatusMenu } from "../../_ui/StatusMenu";
import styles from "./book.module.css";
import { EditReading, RefreshDetails, TbrToggle } from "./BookTools";

export async function generateMetadata({ params }: PageProps<"/bookshelf/books/[id]">): Promise<Metadata> {
  return { title: (await readBook((await params).id))?.title ?? "Book" };
}

const facet = (key: string, value: string) => `/bookshelf/library?${new URLSearchParams({ [key]: value })}`;

function TagLinks({ facetKey, names }: { facetKey: string; names: string[] }) {
  return (
    <>
      {names.map((n, i) => (
        <span key={n}>
          {i ? ", " : ""}
          <Link href={facet(facetKey, n)}>{n}</Link>
        </span>
      ))}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function when(r: Reading): string {
  const [from, to] = [formatDate(r.startedOn), formatDate(r.endedOn)];
  if (r.status === "reading" || r.status === "paused") return from ? `Since ${from}` : "";
  if (from && to && from !== to) return `${from} to ${to}`;
  if (to) return to;
  return from ? `Started ${from}` : "Date not recorded";
}

function ReadingEntry({ book, reading: r, subscription }: { book: BookDetail; reading: Reading; subscription?: string }) {
  const how = [
    labelOf(FORMATS, r.format),
    subscription ?? labelOf(ACCESS_KINDS, r.source),
    r.progress === null || r.status === "finished" ? "" : r.progressUnit === "percent" ? `${r.progress}% in` : `Page ${r.progress}`,
  ].filter(Boolean);
  return (
    <li className={styles.reading}>
      <div className={styles.readingHead}>
        <h3>{labelOf(STATES, r.status)}</h3>
        <Rating value={r.rating} />
        <span className={styles.quiet}>{when(r)}</span>
        <EditReading book={{ id: book.id, title: book.title }} reading={r} label="Edit" />
      </div>
      {how.length ? <p className={styles.quiet}>{how.join(" · ")}</p> : null}
      {r.status === "dnf" ? (
        <p>
          {[
            r.dnfWhere ? `Stopped at: ${r.dnfWhere}.` : "",
            r.dnfReasons.length ? `Why: ${r.dnfReasons.join(", ")}.` : "",
            r.dnfFeeling ? `${labelOf(DNF_FEELINGS, r.dnfFeeling)}.` : "",
            r.dnfRevisit ? `Come back to it? ${labelOf(REVISITS, r.dnfRevisit)}.` : "",
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      ) : null}
      {r.review ? <p className={styles.review}>{r.review}</p> : null}
      {r.positive.length ? <p className={styles.quiet}>What worked: {r.positive.join(", ")}</p> : null}
      {r.negative.length ? <p className={styles.quiet}>What didn’t: {r.negative.join(", ")}</p> : null}
      {r.notes ? (
        <details className={styles.notes}>
          <summary>Private notes</summary>
          <p className={styles.verbatim}>{r.notes}</p>
        </details>
      ) : null}
    </li>
  );
}

function accessLine(a: Access, today: string, subscriptions: Map<string, string>): string {
  const from = (a.subscriptionId && subscriptions.get(a.subscriptionId)) || a.provider;
  return [
    from,
    labelOf(FORMATS, a.format),
    a.returnedOn ? `Returned ${formatDate(a.returnedOn)}` : a.dueOn ? `Due ${formatDate(a.dueOn)}, ${relativeDay(a.dueOn, today)}` : a.borrowedOn ? `Since ${formatDate(a.borrowedOn)}` : "",
    a.renewals ? `Renewed ${a.renewals === 1 ? "once" : `${a.renewals} times`}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

async function Book({ params }: Pick<PageProps<"/bookshelf/books/[id]">, "params">) {
  const { id } = await params;
  const [book, subs, today] = await Promise.all([readBook(id), readSubscriptions(), todayHere()]);
  if (!book) notFound();
  const readings = sortReadings(book.readings);
  const subscriptions = new Map(subs.map((s) => [s.id, s.name]));
  const subscriptionOptions = subs.map((s) => ({ value: s.id, label: s.name }));
  const readingOptions = readings.map((r) => ({ value: r.id, label: `${labelOf(STATES, r.status)}${r.endedOn ? `, ${formatDate(r.endedOn, { short: true })}` : ""}` }));
  const holds = book.holds.filter((h) => h.status === "waiting" || h.status === "ready");
  const oldHolds = book.holds.length - holds.length;
  const ended = readings.some((r) => r.status === "finished" || r.status === "dnf");

  return (
    <article className={styles.layout}>
      <div className={styles.coverSide}>
        <Cover book={book} alt={`Cover of ${book.title}`} eager />
        <CoverButton id={book.id} has={Boolean(book.cover)} />
      </div>

      <div className={styles.main}>
        <header className={styles.header}>
          {book.series.length ? (
            <p className={styles.series}>
              {book.series.map((s, i) => (
                <span key={s.id}>
                  {i ? " · " : ""}
                  <Link href={`/bookshelf/series/${s.id}`}>{s.name}</Link>
                  {s.number === null ? "" : `, ${s.kind === "main" ? "book" : s.kind === "novella" ? "novella" : "side story"} ${s.number}`}
                </span>
              ))}
            </p>
          ) : null}
          <h1 className={styles.title}>{book.title}</h1>
          {book.subtitle ? <p className={styles.subtitle}>{book.subtitle}</p> : null}
          {book.authors.length ? (
            <p className={styles.author}>
              by <TagLinks facetKey="author" names={book.authors} />
            </p>
          ) : null}
          <Rating value={latestRating(book)} />
          <div className={styles.actions}>
            <StatusMenu book={book} />
            {ended || (book.tbr !== null && readings.length) ? <TbrToggle id={book.id} on={book.tbr !== null} /> : null}
            <ButtonLink variant="quiet" href={`/bookshelf/books/${book.id}/edit`}>
              Edit book
            </ButtonLink>
          </div>
        </header>

        {book.description ? <p className={styles.verbatim}>{book.description}</p> : null}

        <Section title="Reading history">
          {readings.length ? (
            <ol className={styles.readings}>
              {readings.map((r) => (
                <ReadingEntry key={r.id} book={book} reading={r} subscription={r.subscriptionId ? subscriptions.get(r.subscriptionId) : undefined} />
              ))}
            </ol>
          ) : (
            <p className={styles.quiet}>You haven’t read this one yet.</p>
          )}
          <EditReading book={{ id: book.id, title: book.title }} label={readings.length ? "Record another time you read it" : "Record a time you read it"} />
        </Section>

        <Section title="Quotes">
          {book.quotes.length ? (
            <ul className={styles.quotes}>
              {book.quotes.map((q) => (
                <li key={q.id}>
                  <blockquote className={styles.verbatim}>{q.body}</blockquote>
                  <span className={styles.quoteFoot}>
                    {q.location ? <span className={styles.quiet}>{q.location}</span> : null}
                    <QuoteButton bookId={book.id} quote={q} readings={readingOptions}>
                      Edit
                    </QuoteButton>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <QuoteButton bookId={book.id} readings={readingOptions}>
            Keep a quote
          </QuoteButton>
        </Section>

        <Section title="How you have it">
          {book.access.length || holds.length ? (
            <ul className={styles.rows}>
              {book.access.map((a) => (
                <li key={a.id}>
                  <div>
                    <strong>{labelOf(ACCESS_KINDS, a.kind)}</strong>
                    <p className={styles.quiet}>{accessLine(a, today, subscriptions)}</p>
                    {a.notes ? <p className={styles.quiet}>{a.notes}</p> : null}
                  </div>
                  <div className={styles.rowActions}>
                    {a.kind === "library" || a.kind === "borrowed" || a.returnedOn || a.dueOn ? <LoanActions loan={a} title={book.title} /> : null}
                    <AccessButton bookId={book.id} access={a} subscriptions={subscriptionOptions} label={`Edit ${labelOf(ACCESS_KINDS, a.kind)}`}>
                      Edit
                    </AccessButton>
                  </div>
                </li>
              ))}
              {holds.map((h) => (
                <li key={h.id}>
                  <div>
                    <strong>On hold</strong>
                    <p className={styles.quiet}>
                      {[h.library, labelOf(HOLD_STATUSES, h.status), h.claimBy ? `Claim by ${formatDate(h.claimBy)}` : h.estimatedOn ? `Expected around ${formatDate(h.estimatedOn)}` : ""].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className={styles.rowActions}>
                    <ClaimHold hold={h} title={book.title} />
                    <HoldButton bookId={book.id} hold={h} label="Edit hold">
                      Edit
                    </HoldButton>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.quiet}>No copies or loans recorded.</p>
          )}
          {oldHolds ? <p className={styles.quiet}>{oldHolds === 1 ? "One earlier hold is" : `${oldHolds} earlier holds are`} listed under Borrowing.</p> : null}
          <div className={styles.rowActions}>
            <AccessButton bookId={book.id} subscriptions={subscriptionOptions}>
              Add a copy or loan
            </AccessButton>
            <HoldButton bookId={book.id}>Add a hold</HoldButton>
          </div>
        </Section>

        {book.clubs.length ? (
          <Section title="Book clubs">
            <ul className={styles.rows}>
              {book.clubs.map((c) => (
                <li key={c.selectionId}>
                  <Link href={`/bookshelf/clubs/${c.clubId}`} className={styles.link}>
                    {c.clubName}
                  </Link>
                  <span className={styles.quiet}>{{ current: "Reading it now", upcoming: "Coming up", past: "Discussed" }[c.state]}</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        <Section title="About this book">
          <dl className={styles.facts}>
            {book.genres.length ? <Fact label="Genres"><TagLinks facetKey="genre" names={book.genres} /></Fact> : null}
            {book.subgenres.length ? <Fact label="Subgenres"><TagLinks facetKey="subgenre" names={book.subgenres} /></Fact> : null}
            {book.tropes.length ? <Fact label="Tropes and themes"><TagLinks facetKey="trope" names={book.tropes} /></Fact> : null}
            {book.moods.length ? <Fact label="Moods"><TagLinks facetKey="mood" names={book.moods} /></Fact> : null}
            {book.published ? <Fact label="Published">{formatDate(book.published)}</Fact> : null}
            {book.pageCount ? <Fact label="Pages">{book.pageCount}</Fact> : null}
            {book.isbn ? <Fact label="ISBN">{book.isbn}</Fact> : null}
            {book.links.length ? (
              <Fact label="Links">
                {book.links.map((l, i) => (
                  <span key={l.url}>
                    {i ? ", " : ""}
                    <a href={l.url} target="_blank" rel="noopener noreferrer">
                      {l.label || new URL(l.url).hostname}
                    </a>
                  </span>
                ))}
              </Fact>
            ) : null}
            <Fact label="Added">{formatDate(book.addedAt)}</Fact>
          </dl>
          <div className={styles.rowActions}>
            <RefreshDetails id={book.id} title={book.title} author={book.authors[0]} hasSource={Boolean(book.providerKey)} />
            <DeleteBook id={book.id} title={book.title} readings={book.readings.length} then="/bookshelf/library" />
          </div>
        </Section>
      </div>
    </article>
  );
}

export default function BookPage({ params }: PageProps<"/bookshelf/books/[id]">) {
  return (
    <PageContent className={styles.page}>
      <BackLink href="/bookshelf/library">Library</BackLink>
      <Suspense fallback={<Loading books={1} />}>
        <Book params={params} />
      </Suspense>
    </PageContent>
  );
}
