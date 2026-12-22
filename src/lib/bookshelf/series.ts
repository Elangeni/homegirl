/** How far along a series is. Pure: works from the installments listed and the owner's readings. */
import { dateSpan, hasFinished, latestRating, openReading, type ShelfBook } from "./model";
import type { Series, SeriesEntry, SeriesStatus } from "./data";

export const SERIES_STATUSES: { value: SeriesStatus; label: string }[] = [
  { value: "want_to_start", label: "Want to start" },
  { value: "in_progress", label: "In progress" },
  { value: "caught_up", label: "Caught up" },
  { value: "completed", label: "Completed" },
  { value: "on_hold", label: "On hold" },
  { value: "abandoned", label: "Abandoned" },
];
export const PUBLICATIONS = [
  { value: "unknown", label: "Not sure" },
  { value: "ongoing", label: "Still being published" },
  { value: "complete", label: "Complete" },
  { value: "hiatus", label: "On hiatus" },
] as const;

export type InstallmentState = "finished" | "reading" | "paused" | "dnf" | "unread" | "upcoming";
export type Installment = SeriesEntry & { label: string; book: ShelfBook | null; state: InstallmentState; rating: number | null };
export type SeriesView = {
  series: Series;
  installments: Installment[];
  authors: string[];
  status: SeriesStatus;
  /** Main installments that are out, and how many of those are finished. */
  released: number;
  finished: number;
  /** The first main installment that's out and not finished, begun or put down. */
  next: Installment | null;
  current: Installment | null;
  averageRating: number | null;
  rated: number;
};

export function viewSeries(series: Series, books: Map<string, ShelfBook>, today: string): SeriesView {
  const installments = series.entries
    .map((e): Installment => {
      const book = e.bookId ? (books.get(e.bookId) ?? null) : null;
      // Not out yet: a stated release date still ahead, and nothing read. No date means out, as far as we know.
      const upcoming = Boolean(e.releaseDate && dateSpan(e.releaseDate).to > today && !book?.readings.length);
      const open = book && openReading(book);
      const state: InstallmentState =
        book && hasFinished(book) ? "finished" : open ? open.status : book?.readings.some((r) => r.status === "dnf") ? "dnf" : upcoming ? "upcoming" : "unread";
      return { ...e, label: book?.title ?? e.title ?? "Untitled", book, state, rating: book ? latestRating(book) : null };
    })
    .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || a.label.localeCompare(b.label));

  const main = installments.filter((i) => i.kind === "main");
  const out = main.filter((i) => i.state !== "upcoming");
  const finished = out.filter((i) => i.state === "finished").length;
  const started = installments.some((i) => i.book?.readings.length);
  const ratings = installments.flatMap((i) => (i.rating === null ? [] : [i.rating]));

  let status: SeriesStatus;
  if (series.statusChoice) status = series.statusChoice;
  else if (!started) status = "want_to_start";
  else if (out.length && finished === out.length) {
    // Only a series known to be complete can be completed; otherwise more may come.
    status = series.publication === "complete" && out.length === main.length ? "completed" : "caught_up";
  } else status = "in_progress";

  return {
    series,
    installments,
    authors: series.authors.length ? series.authors : [...new Set(installments.flatMap((i) => i.book?.authors.slice(0, 1) ?? []))],
    status,
    released: out.length,
    finished,
    next: out.find((i) => i.state === "unread") ?? null,
    current: installments.find((i) => i.state === "reading" || i.state === "paused") ?? null,
    averageRating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    rated: ratings.length,
  };
}

/** Series worth a nudge-free mention on the overview: underway, with something next to read. */
export const activeSeries = (views: SeriesView[]) =>
  views.filter((v) => v.status === "in_progress" && (v.next || v.current));

export function completionStats(views: SeriesView[]) {
  const count = (s: SeriesStatus) => views.filter((v) => v.status === s).length;
  const started = views.filter((v) => v.status !== "want_to_start");
  return {
    total: views.length,
    started: started.length,
    completed: count("completed"),
    caughtUp: count("caught_up"),
    inProgress: count("in_progress"),
    onHold: count("on_hold"),
    abandoned: count("abandoned"),
  };
}
