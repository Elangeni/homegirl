/**
 * Reading statistics, defined once. The rules, which the Insights page also states:
 *   - The unit is a reading, not a book: a reread counts again.
 *   - Finished and put-down readings belong to the period their end date falls in; started
 *     ones to the period of their start date. A partial date counts only when all of it is
 *     inside the period, so "2023" counts in 2023 but not in "March 2023".
 *   - Readings with no date count in All time only; how many were left out is reported.
 *   - Completion rate = finished ÷ (finished + put down). Books still open don't count.
 *   - Ratings average only the readings that have one. Blank is never zero. Put-down
 *     books count when they were given a rating.
 *   - A reading counts once in each of its genres, so shares can add up to more than 100%.
 *   - "Highest rated" needs at least MIN_RATED ratings; fewer is shown as too few to say.
 */
import { ACCESS_KINDS, FORMATS, RATINGS, dateSpan, isDay, labelOf, type Reading, type ShelfBook } from "./model";

export const MIN_RATED = 3;

export type Period = { kind: "all" } | { kind: "year"; year: string } | { kind: "range"; from: string; to: string };

export function parsePeriod(params: { year?: unknown; from?: unknown; to?: unknown }): Period {
  if (typeof params.year === "string" && /^\d{4}$/.test(params.year)) return { kind: "year", year: params.year };
  if (isDay(params.from) && isDay(params.to) && params.from <= params.to) return { kind: "range", from: params.from, to: params.to };
  return { kind: "all" };
}

export function inPeriod(date: string | null, period: Period): boolean {
  if (period.kind === "all") return true;
  if (!date) return false;
  const span = dateSpan(date);
  const [from, to] = period.kind === "year" ? [`${period.year}-01-01`, `${period.year}-12-31`] : [period.from, period.to];
  return span.from >= from && span.to <= to;
}

export type Read = { book: ShelfBook; reading: Reading };
export const allReads = (books: ShelfBook[]): Read[] => books.flatMap((book) => book.readings.map((reading) => ({ book, reading })));

export type Group = {
  name: string;
  finished: number;
  dnf: number;
  rated: number;
  average: number | null;
  completion: number | null;
};

const mean = (n: number[]) => (n.length ? n.reduce((a, b) => a + b, 0) / n.length : null);

/** Groups ended readings by whatever names they have; a reading with several counts once in each. */
export function groupBy(ended: Read[], namesOf: (r: Read) => string[]): Group[] {
  const groups = new Map<string, Read[]>();
  for (const r of ended) for (const name of new Set(namesOf(r))) groups.set(name, [...(groups.get(name) ?? []), r]);
  return [...groups]
    .map(([name, reads]) => {
      const finished = reads.filter((r) => r.reading.status === "finished").length;
      const ratings = reads.flatMap((r) => (r.reading.rating === null ? [] : [r.reading.rating]));
      return { name, finished, dnf: reads.length - finished, rated: ratings.length, average: mean(ratings), completion: finished / reads.length };
    })
    .sort((a, b) => b.finished - a.finished || b.dnf - a.dnf || a.name.localeCompare(b.name));
}

export const highestRated = (groups: Group[]) =>
  groups.filter((g) => g.rated >= MIN_RATED).sort((a, b) => b.average! - a.average! || b.rated - a.rated || a.name.localeCompare(b.name));

export const GROUPINGS = {
  genre: (r: Read) => r.book.genres,
  subgenre: (r: Read) => r.book.subgenres,
  trope: (r: Read) => r.book.tropes,
  author: (r: Read) => r.book.authors,
  format: (r: Read) => (r.reading.format ? [labelOf(FORMATS, r.reading.format)] : ["Not recorded"]),
  source: (r: Read) => (r.reading.source ? [labelOf(ACCESS_KINDS, r.reading.source)] : ["Not recorded"]),
  reason: (r: Read) => (r.reading.status === "dnf" ? r.reading.dnfReasons : []),
  rating: (r: Read) => (r.reading.rating === null ? [] : [String(r.reading.rating)]),
  outcome: (r: Read) => [r.reading.status],
  /** 'YYYY' or 'YYYY-MM' of the end date, for the activity chart. */
  when: (r: Read) => (r.reading.endedOn ? [r.reading.endedOn.slice(0, 4), r.reading.endedOn.slice(0, 7)] : []),
} as const;
export type Grouping = keyof typeof GROUPINGS;

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Books finished per month for a year or a range up to two years; per year otherwise. */
function activity(finished: Read[], period: Period) {
  const count = (key: string) => finished.filter((r) => r.reading.endedOn?.startsWith(key)).length;
  const dates = finished.flatMap((r) => (r.reading.endedOn ? [r.reading.endedOn] : []));
  const byMonth = period.kind === "year" || (period.kind === "range" && Number(period.to.slice(0, 4)) - Number(period.from.slice(0, 4)) < 2);
  if (byMonth) {
    const [from, to] = period.kind === "year" ? [`${period.year}-01`, `${period.year}-12`] : period.kind === "range" ? [period.from.slice(0, 7), period.to.slice(0, 7)] : ["", ""];
    const points: { key: string; label: string; count: number }[] = [];
    for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5)); `${y}-${String(m).padStart(2, "0")}` <= to; m === 12 ? (y++, (m = 1)) : m++) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      points.push({ key, label: from.slice(0, 4) === to.slice(0, 4) ? MONTH[m - 1] : `${MONTH[m - 1]} ${String(y).slice(2)}`, count: count(key) });
    }
    return { unit: "month" as const, points, vague: dates.filter((d) => d.length === 4).length };
  }
  if (!dates.length) return { unit: "year" as const, points: [], vague: 0 };
  const ys = dates.map((d) => Number(d.slice(0, 4)));
  const points = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) points.push({ key: String(y), label: String(y), count: count(String(y)) });
  return { unit: "year" as const, points, vague: 0 };
}

export function insights(books: ShelfBook[], period: Period) {
  const reads = allReads(books);
  const ended = reads.filter((r) => (r.reading.status === "finished" || r.reading.status === "dnf") && inPeriod(r.reading.endedOn, period));
  const finished = ended.filter((r) => r.reading.status === "finished");
  const dnf = ended.filter((r) => r.reading.status === "dnf");
  const started = reads.filter((r) => r.reading.startedOn && inPeriod(r.reading.startedOn, period));
  const ratings = ended.flatMap((r) => (r.reading.rating === null ? [] : [r.reading.rating]));
  const pages = finished.flatMap((r) => (r.book.pageCount ? [r.book.pageCount] : []));
  const undated = reads.filter((r) => (r.reading.status === "finished" || r.reading.status === "dnf") && !r.reading.endedOn).length;
  const group = (k: Grouping) => groupBy(ended, GROUPINGS[k]);
  return {
    ended,
    finished: finished.length,
    uniqueBooks: new Set(finished.map((r) => r.book.id)).size,
    rereads: finished.length - new Set(finished.map((r) => r.book.id)).size,
    dnf: dnf.length,
    started: started.length,
    /** In All time, readings with no start date at all. */
    startUnknown: reads.filter((r) => !r.reading.startedOn).length,
    completion: ended.length ? finished.length / ended.length : null,
    average: mean(ratings),
    rated: ratings.length,
    unrated: ended.length - ratings.length,
    distribution: RATINGS.map((value) => ({ value, count: ratings.filter((r) => r === value).length })),
    pages: { total: pages.reduce((a, b) => a + b, 0), counted: pages.length },
    undated,
    genres: group("genre"),
    subgenres: group("subgenre"),
    authors: group("author"),
    formats: group("format"),
    sources: group("source"),
    reasons: groupBy(dnf, GROUPINGS.reason).sort((a, b) => b.dnf - a.dnf || a.name.localeCompare(b.name)),
    reasonsRecorded: dnf.filter((r) => r.reading.dnfReasons.length).length,
    feelings: {
      disliked: dnf.filter((r) => r.reading.dnfFeeling === "disliked").length,
      notInMood: dnf.filter((r) => r.reading.dnfFeeling === "not_in_mood").length,
    },
    activity: activity(finished, period),
  };
}
export type Insights = ReturnType<typeof insights>;

/** The readings behind one bar of a chart. */
export function drill(ended: Read[], grouping: Grouping, name: string): Read[] {
  return ended.filter((r) => GROUPINGS[grouping](r).includes(name) && (grouping !== "when" || r.reading.status === "finished"));
}

/** Years with anything started, finished or put down, newest first. */
export function readingYears(books: ShelfBook[]): string[] {
  const years = allReads(books).flatMap(({ reading }) => [reading.startedOn, reading.endedOn].flatMap((d) => (d ? [d.slice(0, 4)] : [])));
  return [...new Set(years)].sort().reverse();
}

export const percent = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
export const stars = (n: number | null) => (n === null ? "—" : n.toFixed(2).replace(/0$/, ""));

const BANDS: [label: string, from: number, to: number][] = [
  ["4.5–5", 4.5, 5],
  ["3.5–4", 3.5, 4],
  ["2.5–3", 2.5, 3],
  ["1.5–2", 1.5, 2],
  ["0.5–1", 0.5, 1],
];

/**
 * A year on one screen, laid out like the overview page of the owner's own tracker. Books
 * open now count toward the total. Before anything is recorded in a new year, it shows the
 * latest year that has something.
 */
export function overview(books: ShelfBook[], thisYear: string) {
  const year = readingYears(books).find((y) => y <= thisYear) ?? thisYear;
  const stats = insights(books, { kind: "year", year });
  const open = year === thisYear ? allReads(books).filter((r) => r.reading.status === "reading" || r.reading.status === "paused").length : 0;
  const count = (from: number, to: number) => stats.distribution.filter((d) => d.value >= from && d.value <= to).reduce((n, d) => n + d.count, 0);
  return {
    year,
    total: stats.ended.length + open,
    finished: stats.finished,
    open,
    dnf: stats.dnf,
    average: stats.average,
    rated: stats.rated,
    completion: stats.completion,
    /** Most books, finished or not; ties in alphabetical order. */
    subgenres: stats.subgenres
      .map((g) => ({ name: g.name, count: g.finished + g.dnf }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 3),
    bands: BANDS.map(([label, from, to]) => ({ label, count: count(from, to) })),
    topGenre: highestRated(stats.genres)[0] ?? null,
    fiveStar: stats.rated ? count(5, 5) / stats.rated : null,
  };
}
