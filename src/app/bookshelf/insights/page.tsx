import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import {
  GROUPINGS,
  MIN_RATED,
  drill,
  highestRated,
  insights,
  parsePeriod,
  percent,
  readingYears,
  stars,
  type Group,
  type Grouping,
  type Insights,
  type Period,
} from "@/lib/bookshelf/insights";
import { STATES, formatDate, labelOf } from "@/lib/bookshelf/model";
import { completionStats, viewSeries } from "@/lib/bookshelf/series";
import { readSeries, readShelf, todayHere } from "@/lib/bookshelf/server";
import { ButtonLink } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "../_ui/Cover";
import lists from "../_ui/lists.module.css";
import { Empty, Loading, Section, ShelfHeader } from "../_ui/Page";
import { Rating } from "../_ui/StarRow";
import styles from "./insights.module.css";
import { RangeForm } from "./RangeForm";

export const metadata: Metadata = { title: "Insights" };

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const TOP = 8;

type Shown = { grouping: Grouping; name: string } | null;
type View = { stats: Insights; period: Period; shown: Shown };

const periodQuery = (p: Period): Record<string, string> => (p.kind === "year" ? { year: p.year } : p.kind === "range" ? { from: p.from, to: p.to } : {});
const href = (period: Period, show?: Shown) => {
  const q = new URLSearchParams({ ...periodQuery(period), ...(show ? { show: `${show.grouping}:${show.name}` } : {}) }).toString();
  return `/bookshelf/insights${q ? `?${q}` : ""}`;
};

/** The books behind a bar, opened beneath the chart it belongs to. */
function Behind({ view, grouping, title }: { view: View; grouping: Grouping | Grouping[]; title?: (name: string) => string }) {
  const { shown, stats, period } = view;
  if (!shown || ![grouping].flat().includes(shown.grouping)) return null;
  const reads = drill(stats.ended, shown.grouping, shown.name);
  return (
    <div className={styles.behind} role="region" aria-label={`Books behind ${shown.name}`}>
      <div className={styles.behindHead}>
        <h3>{title ? title(shown.name) : shown.name}</h3>
        <Link href={href(period)} scroll={false}>
          Close
        </Link>
      </div>
      <ul className={styles.books}>
        {reads.map(({ book, reading }) => (
          <li key={reading.id}>
            <Link href={`/bookshelf/books/${book.id}`}>
              <Cover book={book} />
              <span>{book.title}</span>
            </Link>
            <Rating value={reading.rating} />
            <small>{[reading.status === "dnf" ? labelOf(STATES, "dnf") : "", formatDate(reading.endedOn, { short: true })].filter(Boolean).join(" · ") || "No date"}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Bar = { name: string; label?: string; value: number; shown: string; detail: string };
/** Horizontal bars, one hue: length is the value, the number is written at the end. */
function Bars({ bars, max, view, grouping, caption }: { bars: Bar[]; max: number; view: View; grouping: Grouping; caption: string }) {
  return (
    <ul className={styles.bars} aria-label={caption}>
      {bars.map((b) => {
        const on = view.shown?.grouping === grouping && view.shown.name === b.name;
        return (
          <li key={b.name}>
            <Link href={href(view.period, on ? null : { grouping, name: b.name })} scroll={false} aria-current={on || undefined} className={styles.bar}>
              <span className={styles.barName}>{b.label ?? b.name}</span>
              <span className={styles.track} aria-hidden="true">
                <i style={{ width: `${max ? (b.value / max) * 100 : 0}%` }} />
              </span>
              <span className={styles.barValue}>{b.shown}</span>
              <span className={styles.tip} role="tooltip">
                {b.detail}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Upright columns, for time and for the star scale. */
function Columns({ points, view, grouping, caption }: { points: { name: string; label: string; count: number; detail: string }[]; view: View; grouping: Grouping; caption: string }) {
  const max = Math.max(1, ...points.map((p) => p.count));
  const crowded = points.length > 14;
  return (
    <div className={styles.columnsScroll}>
      <ul className={styles.columns} aria-label={caption} style={{ minWidth: crowded ? points.length * 34 : undefined }}>
        {points.map((p) => {
          const on = view.shown?.grouping === grouping && view.shown.name === p.name;
          const inner = (
            <>
              <span className={styles.column} aria-hidden="true">
                <span className={styles.columnValue}>{p.count || ""}</span>
                <i style={{ height: Math.round((p.count / max) * 150) }} />
              </span>
              <span className={styles.columnLabel}>{p.label}</span>
            </>
          );
          return (
            <li key={p.name}>
              {p.count ? (
                <Link href={href(view.period, on ? null : { grouping, name: p.name })} scroll={false} aria-current={on || undefined} aria-label={p.detail} title={p.detail}>
                  {inner}
                </Link>
              ) : (
                <span aria-label={p.detail}>{inner}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const detail = (g: Group) => `${n(g.finished, "finished", "finished")}, ${g.dnf} put down, ${g.rated ? `${stars(g.average)} average of ${n(g.rated, "rating")}` : "not rated"}`;

/** What's read most beside what's enjoyed most: two questions, two lists. */
function MostAndBest({ groups, grouping, view, noun }: { groups: Group[]; grouping: Grouping; view: View; noun: string }) {
  const most = groups.filter((g) => g.finished).slice(0, TOP);
  const best = highestRated(groups).slice(0, TOP);
  const thin = groups.filter((g) => g.rated > 0 && g.rated < MIN_RATED).length;
  if (!groups.length) return <p className={styles.quiet}>None of the books here have {noun} recorded.</p>;
  return (
    <>
      <div className={styles.two}>
        <div>
          <h3 className={styles.chartTitle}>Read most</h3>
          <p className={styles.quiet}>Times finished</p>
          <Bars caption={`${noun}, by times finished`} grouping={grouping} view={view} max={most[0]?.finished ?? 0} bars={most.map((g) => ({ name: g.name, value: g.finished, shown: String(g.finished), detail: detail(g) }))} />
        </div>
        <div>
          <h3 className={styles.chartTitle}>Enjoyed most</h3>
          <p className={styles.quiet}>Average stars, with at least {MIN_RATED} ratings</p>
          {best.length ? (
            <Bars caption={`${noun}, by average rating`} grouping={grouping} view={view} max={5} bars={best.map((g) => ({ name: g.name, value: g.average!, shown: `${stars(g.average)} (${g.rated})`, detail: detail(g) }))} />
          ) : (
            <p>Not enough ratings to say yet.</p>
          )}
          {thin ? <p className={styles.quiet}>{thin} more with only one or two ratings, too few to rank.</p> : null}
        </div>
      </div>
      <Behind view={view} grouping={grouping} />
    </>
  );
}

function GroupTable({ groups, title }: { groups: Group[]; title: string }) {
  if (!groups.length) return null;
  return (
    <details className={lists.fold}>
      <summary>{title}</summary>
      <div className={styles.tableScroll}>
        <table className={lists.table}>
          <thead>
            <tr>
              {["Name", "Finished", "Put down", "Finished once begun", "Average", "Ratings"].map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.name}>
                <td>{g.name}</td>
                <td>{g.finished}</td>
                <td>{g.dnf}</td>
                <td>
                  {percent(g.completion)} <span className={styles.quiet}>of {g.finished + g.dnf}</span>
                </td>
                <td>{stars(g.average)}</td>
                <td>{g.rated}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Stat({ value, label, note }: { value: ReactNode; label: string; note?: string }) {
  return (
    <div>
      <dd>{value}</dd>
      <dt>
        {label}
        {note ? <small>{note}</small> : null}
      </dt>
    </div>
  );
}

async function Stats({ searchParams }: Pick<PageProps<"/bookshelf/insights">, "searchParams">) {
  const [params, books, allSeries, today] = await Promise.all([searchParams, readShelf(), readSeries(), todayHere()]);
  const period = parsePeriod(params);
  const stats = insights(books, period);
  const years = readingYears(books);
  const [group, ...rest] = typeof params.show === "string" ? params.show.split(":") : [];
  const shown: Shown = group && group in GROUPINGS && rest.length ? { grouping: group as Grouping, name: rest.join(":") } : null;
  const view = { stats, period, shown };
  const series = completionStats(allSeries.map((s) => viewSeries(s, new Map(books.map((b) => [b.id, b])), today)));
  const when = period.kind === "all" ? "all time" : period.kind === "year" ? period.year : `${formatDate(period.from, { short: true })} to ${formatDate(period.to, { short: true })}`;
  const most = stats.genres[0];
  const best = highestRated(stats.genres)[0];

  if (!books.some((b) => b.readings.length))
    return (
      <Empty
        title="Nothing to count yet."
        action={
          <>
            <ButtonLink href="/bookshelf/add?to=finished">Add a book you’ve read</ButtonLink>
            <ButtonLink href="/bookshelf/data" variant="quiet">
              Bring in a spreadsheet
            </ButtonLink>
          </>
        }
      >
        Once you’ve recorded some reading, this page shows what you read and what you enjoy.
      </Empty>
    );

  return (
    <>
      <nav className={styles.periods} aria-label="Period">
        <Link href="/bookshelf/insights" aria-current={period.kind === "all" ? "page" : undefined}>
          All time
        </Link>
        {years.map((y) => (
          <Link key={y} href={href({ kind: "year", year: y })} aria-current={period.kind === "year" && period.year === y ? "page" : undefined}>
            {y}
          </Link>
        ))}
        <RangeForm from={period.kind === "range" ? period.from : ""} to={period.kind === "range" ? period.to : ""} on={period.kind === "range"} />
      </nav>

      <section aria-label={`Summary, ${when}`}>
        <dl className={styles.stats}>
          <Stat value={stats.finished} label="finished" note={stats.rereads ? `${n(stats.rereads, "reread")} included` : undefined} />
          <Stat value={stats.started} label="started" note={period.kind === "all" && stats.startUnknown ? `${stats.startUnknown} with no start date` : undefined} />
          <Stat value={stats.dnf} label="put down" />
          <Stat value={percent(stats.completion)} label="finished once begun" note={stats.ended.length ? `of ${stats.ended.length}` : undefined} />
          <Stat value={stars(stats.average)} label="average rating" note={`${n(stats.rated, "rating")}${stats.unrated ? `, ${stats.unrated} unrated` : ""}`} />
          {stats.pages.counted ? <Stat value={stats.pages.total.toLocaleString("en-US")} label="pages finished" note={stats.pages.counted < stats.finished ? `from ${stats.pages.counted} with a page count` : undefined} /> : null}
        </dl>
        {period.kind !== "all" && stats.undated ? <p className={styles.quiet}>{n(stats.undated, "reading has", "readings have")} no end date, so {stats.undated === 1 ? "it’s" : "they’re"} only in All time.</p> : null}
      </section>

      {!stats.ended.length ? (
        <p>Nothing finished or put down in {when}.</p>
      ) : (
        <>
          {most && best && most.name !== best.name && most.finished >= 2 ? (
            <p className={styles.remark}>
              You read {most.name.toLowerCase()} the most, but {best.name.toLowerCase()} is what you rate highest.
            </p>
          ) : null}

          <Section title="When you finished books">
            <Columns
              caption={`Books finished per ${stats.activity.unit}`}
              grouping="when"
              view={view}
              points={stats.activity.points.map((p) => ({ name: p.key, label: p.label, count: p.count, detail: `${formatDate(p.key)}: ${p.count} finished` }))}
            />
            {stats.activity.vague ? <p className={styles.quiet}>{n(stats.activity.vague, "book")} known only to the year, so not placed in a month.</p> : null}
            <Behind view={view} grouping="when" title={(k) => `Finished in ${formatDate(k)}`} />
          </Section>

          <Section title="How you rated them">
            {stats.rated ? (
              <Columns caption="Readings at each rating" grouping="rating" view={view} points={stats.distribution.map((d) => ({ name: String(d.value), label: String(d.value).replace(".5", "½").replace(/^0½/, "½"), count: d.count, detail: `${d.value} stars: ${n(d.count, "reading")}` }))} />
            ) : (
              <p className={styles.quiet}>No ratings here.</p>
            )}
            <Behind view={view} grouping="rating" title={(k) => `Rated ${k}`} />
          </Section>

          <Section title="Genres" link={{ href: "/bookshelf/insights/fingerprint", label: "What makes a book yours" }}>
            <MostAndBest groups={stats.genres} grouping="genre" view={view} noun="genres" />
            <GroupTable groups={stats.genres} title="Every genre, with completion rates" />
          </Section>
          <Section title="Subgenres">
            <MostAndBest groups={stats.subgenres} grouping="subgenre" view={view} noun="subgenres" />
            <GroupTable groups={stats.subgenres} title="Every subgenre, with completion rates" />
          </Section>
          <Section title="Authors">
            <MostAndBest groups={stats.authors} grouping="author" view={view} noun="authors" />
          </Section>

          {stats.dnf ? (
            <Section title="Books you put down">
              <p>
                {[
                  stats.feelings.notInMood ? `${stats.feelings.notInMood} just weren’t for that moment` : "",
                  stats.feelings.disliked ? `${stats.feelings.disliked} you didn’t like` : "",
                  stats.dnf - stats.feelings.notInMood - stats.feelings.disliked ? `${stats.dnf - stats.feelings.notInMood - stats.feelings.disliked} you didn’t say` : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                .
              </p>
              {stats.reasons.length ? (
                <>
                  <p className={styles.quiet}>Reasons, from the {stats.reasonsRecorded} of {stats.dnf} with one recorded. A book can have several.</p>
                  <Bars caption="Reasons for stopping" grouping="reason" view={view} max={stats.reasons[0].dnf} bars={stats.reasons.map((g) => ({ name: g.name, value: g.dnf, shown: String(g.dnf), detail: `Given for ${n(g.dnf, "book")}` }))} />
                </>
              ) : null}
              <Behind view={view} grouping="reason" />
            </Section>
          ) : null}

          <Section title="How you read them">
            <div className={styles.two}>
              {(
                [
                  ["Format", "format", stats.formats],
                  ["Source", "source", stats.sources],
                ] as const
              ).map(([title, grouping, groups]) => (
                <div key={grouping}>
                  <h3 className={styles.chartTitle}>{title}</h3>
                  <p className={styles.quiet}>Finished and put down</p>
                  <Bars caption={title} grouping={grouping} view={view} max={Math.max(...groups.map((g) => g.finished + g.dnf))} bars={groups.map((g) => ({ name: g.name, value: g.finished + g.dnf, shown: String(g.finished + g.dnf), detail: detail(g) }))} />
                </div>
              ))}
            </div>
            <Behind view={view} grouping={["format", "source"]} />
          </Section>
        </>
      )}

      {series.total ? (
        <Section title="Series" link={{ href: "/bookshelf/series", label: "All series" }}>
          <p>
            Of {n(series.started, "series", "series")} you’ve started, {series.completed} completed, {series.caughtUp} caught up, {series.inProgress} in progress, {series.onHold} on hold and {series.abandoned} abandoned.
          </p>
          <p className={styles.quiet}>As of today, whatever period is chosen above.</p>
        </Section>
      ) : null}

      <details className={lists.fold}>
        <summary>How these are counted</summary>
        <ul className={styles.rules}>
          <li>Each time you read a book counts, so a reread counts again.</li>
          <li>Finished and put-down books belong to the period their end date falls in, and started ones to their start date. A date known only to the year counts in that year, not in a month.</li>
          <li>Readings with no date are only in All time.</li>
          <li>“Finished once begun” is finished ÷ (finished + put down). Books you’re still reading don’t count either way.</li>
          <li>Averages use only the readings you rated. A missing rating is never a zero.</li>
          <li>A book with several genres counts once in each, so genres add up to more than the total.</li>
          <li>“Enjoyed most” needs at least {MIN_RATED} ratings, and the number of ratings is always shown.</li>
        </ul>
      </details>
    </>
  );
}

export default function InsightsPage({ searchParams }: PageProps<"/bookshelf/insights">) {
  return (
    <PageContent>
      <ShelfHeader
        title="Insights"
        lede="What you read, and what you enjoy. They aren’t always the same."
        action={
          <ButtonLink variant="quiet" href="/bookshelf/insights/fingerprint">
            Your reading fingerprint
          </ButtonLink>
        }
      />
      <Suspense fallback={<Loading books={3} />}>
        <Stats searchParams={searchParams} />
      </Suspense>
    </PageContent>
  );
}
