/**
 * Turns spreadsheet rows into books and readings, and explains itself: every row ends up
 * new, added to a book already here, skipped with a reason, or in need of attention.
 * Pure, so the preview in the browser shows exactly what will be saved.
 */
import { findDuplicates, isPartialDate, matchKey, normalizeIsbn, startsAfterEnd, type AccessKind, type Matchable, type ReadingFormat, type ReadingStatus } from "../model";
import type { BookDraft, ReadingDraft } from "../write";

export type Target =
  | "title" | "subtitle" | "author" | "status" | "rating" | "started" | "finished" | "genre" | "subgenre" | "trope" | "mood"
  | "series" | "seriesNumber" | "format" | "source" | "review" | "notes" | "positive" | "negative" | "dnfReason" | "dnfWhere"
  | "pages" | "isbn" | "published" | "description" | "ignore";

export const TARGETS: { value: Target; label: string }[] = [
  { value: "ignore", label: "Don’t import (still kept in the import record)" },
  { value: "title", label: "Title" },
  { value: "subtitle", label: "Subtitle" },
  { value: "author", label: "Author" },
  { value: "status", label: "Status" },
  { value: "rating", label: "Rating" },
  { value: "started", label: "Date started" },
  { value: "finished", label: "Date finished or stopped" },
  { value: "genre", label: "Genre" },
  { value: "subgenre", label: "Subgenre" },
  { value: "trope", label: "Tropes or themes" },
  { value: "mood", label: "Mood" },
  { value: "series", label: "Series" },
  { value: "seriesNumber", label: "Number in series" },
  { value: "format", label: "Format" },
  { value: "source", label: "Source" },
  { value: "review", label: "Review or thoughts" },
  { value: "notes", label: "Personal notes" },
  { value: "positive", label: "What I liked (tags)" },
  { value: "negative", label: "What I didn’t like (tags)" },
  { value: "dnfReason", label: "Why I stopped (tags)" },
  { value: "dnfWhere", label: "Where I stopped" },
  { value: "pages", label: "Page count" },
  { value: "isbn", label: "ISBN" },
  { value: "published", label: "Publication date" },
  { value: "description", label: "Description" },
];

const GUESSES: [Target, RegExp][] = [
  ["subtitle", /^sub ?title$/],
  ["title", /^(book )?(title|name)$|^books?$|^book title$/],
  ["seriesNumber", /series (number|no|num|position|order|#)|^(book )?(number|#|no)( in series)?$|^installment|^volume$|^book no$/],
  ["series", /^(series|part of)( name| title)?$/],
  ["author", /\bauthors?\b|^writer$|^by$/],
  ["dnfReason", /(dnf|stopp|quit|abandon).*(reason|why)|(reason|why).*(dnf|stop|quit|abandon)/],
  ["dnfWhere", /(dnf|stopp|quit).*(where|at|page|percent|%)|^where .*stop/],
  ["status", /^(reading )?(status|state|shelf|exclusive shelf)$|read\?$|^finished\?$/],
  ["rating", /^(my |star |overall )*(rating|stars?|score|rate)s?( out of \d+| \/ ?\d+)?$/],
  ["started", /start|began|begun/],
  ["finished", /finish|completed?( on| date)?$|date read|read date|^end( date)?$|^ended|date (completed|stopped|ended)|^year read$/],
  ["subgenre", /sub ?-?genres?/],
  ["genre", /\bgenres?\b|^category$|^categories$/],
  ["trope", /tropes?|themes?|^tags?$/],
  ["mood", /^moods?$|^vibes?$/],
  ["format", /^(book )?format$|^medium$|^type$/],
  ["source", /^source$|where.*(got|from)|obtained|^platform$|^library ?\/? ?own/],
  ["review", /review|thoughts|opinion|comments?/],
  ["positive", /^(what i )?(liked|loved|pros)$/],
  ["negative", /^(what i )?(disliked|didn.?t like|cons)$/],
  ["notes", /notes?/],
  ["pages", /pages?( count)?$|page ?count|number of pages|^length$/],
  ["isbn", /^isbn ?-?(10|13)?$/],
  ["published", /publi(shed|cation)/],
  ["description", /description|synopsis|summary|blurb/],
];

export function guessTarget(header: string): Target {
  const h = header.toLowerCase().replace(/[_\s]+/g, " ").replace(/\s*\(.*?\)\s*$/, "").replace(/[:*]/g, "").trim();
  return GUESSES.find(([, re]) => re.test(h))?.[0] ?? "ignore";
}

/** A starting mapping from the headers; each target is used once, the first column that fits. */
export function guessMapping(header: string[]): Target[] {
  const used = new Set<Target>();
  return header.map((h) => {
    const t = guessTarget(h);
    if (t === "ignore" || used.has(t)) return "ignore";
    used.add(t);
    return t;
  });
}

/** The row most like a header among the first few: the one naming the most things we know. */
export function guessHeaderRow(rows: string[][]): number {
  let best = { at: rows.findIndex((r) => r.some((c) => c.trim())), score: 0 };
  rows.slice(0, 25).forEach((r, at) => {
    const known = new Set(r.map(guessTarget).filter((t) => t !== "ignore"));
    const score = known.size + (known.has("title") ? 2 : 0);
    if (score > best.score) best = { at, score };
  });
  return Math.max(0, best.at);
}

export type RowStatus = ReadingStatus | "want" | "shelf";
export const ROW_STATUSES: { value: RowStatus; label: string }[] = [
  { value: "finished", label: "Finished" },
  { value: "reading", label: "Currently reading" },
  { value: "paused", label: "Paused" },
  { value: "dnf", label: "Did not finish" },
  { value: "want", label: "Want to read" },
  { value: "shelf", label: "Just add the book, with no reading" },
];
const STATUS_WORDS: [RowStatus, RegExp][] = [
  ["dnf", /^(dnf(?:[’']?e?d)?|did ?n.?t finish|did not finish|abandoned|quit|gave up|stopped|unfinished)\b/],
  ["want", /^(tbr|want( to read)?|to[- ]?(be[- ])?read|to read|wish ?list|not started|unread|plan(ned)?( to read)?|not yet|up next|next)$/],
  ["paused", /^(paused?|on[- ]hold|on pause)$/],
  ["reading", /^((currently |now |still )?reading|in[- ]progress|started|current)$/],
  ["finished", /^(finished|read|completed?|done|re-?read|yes|true|y|✓|✔️?|✅|x)$/],
];
export const readStatus = (value: string): RowStatus | null => STATUS_WORDS.find(([, re]) => re.test(value.trim().toLowerCase()))?.[0] ?? null;

export type ImportOptions = {
  /** Column position → what it is. */
  mapping: Target[];
  ratingScale: 5 | 10 | 100;
  dateOrder: "mdy" | "dmy";
  /** What a row with no status, dates or rating to go by becomes. */
  defaultStatus: RowStatus;
  /** Status words we don't know, as the owner explained them. */
  statusWords: Record<string, RowStatus>;
  /** Import identical rows as separate rereads instead of skipping them. */
  keepRepeats: boolean;
};

const NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function readDate(value: string, order: "mdy" | "dmy"): string | null {
  const s = value.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, "").replace(/[T ]\d{1,2}:\d{2}.*$/, "");
  const make = (y: string | number, m?: string | number, d?: string | number) => {
    let year = Number(y);
    if (year < 100) year += year < 70 ? 2000 : 1900;
    const out = [String(year).padStart(4, "0"), ...(m ? [String(m).padStart(2, "0")] : []), ...(m && d ? [String(d).padStart(2, "0")] : [])].join("-");
    return isPartialDate(out) && year >= 1000 ? out : null;
  };
  const month = (w: string) => NAMES.indexOf(w.slice(0, 3).toLowerCase()) + 1;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?$/.exec(s))) return make(m[1], m[2], m[3]);
  if ((m = /^(\d{4})$/.exec(s))) return make(m[1]);
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s))) return order === "mdy" ? make(m[3], m[1], m[2]) : make(m[3], m[2], m[1]);
  if ((m = /^(\d{1,2})[-/](\d{4})$/.exec(s))) return make(m[2], m[1]);
  if ((m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s)) && month(m[1])) return make(m[3], month(m[1]), m[2]);
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4})$/i.exec(s)) && month(m[2])) return make(m[3], month(m[2]), m[1]);
  if ((m = /^([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(s)) && month(m[1])) return make(m[2], month(m[1]));
  return null;
}

/** Whichever order reads more of the dates; a stray bad one doesn't flip the column. Month first when it's a tie. */
export function guessDateOrder(dates: string[]): "mdy" | "dmy" {
  const reads = (order: "mdy" | "dmy") => dates.filter((d) => readDate(d, order)).length;
  return reads("dmy") > reads("mdy") ? "dmy" : "mdy";
}

/** A rating in halves out of five, and a note when it had to be rounded. Blank and zero mean "not rated". */
export function readRating(value: string, scale: 5 | 10 | 100): { rating: number | null; note?: string } | null {
  const s = value.trim();
  if (!s || /^(n\/?a|none|-+|—|unrated|not rated)$/i.test(s)) return { rating: null };
  let n: number;
  let of: number = scale;
  const filled = (s.match(/★|⭐|🌟/gu) ?? []).length;
  if (filled && !/\d/.test(s.replace(/½/g, ""))) {
    // "½ ★" is half a star; "★½" is one and a half.
    n = /^½\s*(?:★|⭐|🌟)$/u.test(s) ? 0.5 : filled + (/½|⯨|\.5/.test(s) ? 0.5 : 0);
    of = 5;
  } else {
    const m = /^(\d+(?:[.,]\d+)?)?\s*(½|1\/2)?\s*(?:(?:\/|out of)\s*(\d+))?\s*(?:stars?|★|⭐|%)?$/iu.exec(s);
    if (!m || (!m[1] && !m[2])) return null;
    n = Number((m[1] ?? "0").replace(",", ".")) + (m[2] ? 0.5 : 0);
    if (m[3]) of = Number(m[3]);
  }
  if (!of || n < 0 || n > of) return null;
  if (n === 0) return { rating: null, note: "A rating of 0 is treated as not rated." };
  const exact = (n / of) * 5;
  const rating = Math.min(5, Math.max(0.5, Math.round(exact * 2) / 2));
  return Math.abs(rating - exact) > 0.001 ? { rating, note: `Rating ${s} rounded to ${rating}.` } : { rating };
}

export function readFormat(value: string): ReadingFormat | null {
  if (/audio|audible|listen/i.test(value)) return "audiobook";
  if (/e-?book|kindle|kobo|digital|e-?reader|epub|nook/i.test(value)) return "ebook";
  if (/print|physical|paper|hard|book/i.test(value)) return "physical";
  return null;
}
export function readSource(value: string): AccessKind | null {
  if (/kindle unlimited|^ku$/i.test(value)) return "kindle_unlimited";
  if (/library|libby|overdrive|hoopla/i.test(value)) return "library";
  if (/borrow|friend|lent|loan/i.test(value)) return "borrowed";
  if (/subscription|scribd|everand|spotify|audible plus/i.test(value)) return "subscription";
  if (/audible|audiobook/i.test(value)) return "audiobook";
  if (/kindle|e-?book|kobo|digital/i.test(value)) return "ebook";
  if (/own|bought|purchas|physical|print|hard|paper|book ?(store|shop)|gift/i.test(value)) return "physical";
  if (/other/i.test(value)) return "other";
  return null;
}

const many = (value: string) => value.split(/[,;|\n]|\s\/\s/).map((s) => s.trim()).filter(Boolean);
/** "Le Guin, Ursula K." is one person; "Neil Gaiman, Terry Pratchett" is two. */
export function readAuthors(value: string): string[] {
  return value.split(/;|\n|\s&\s|\s+and\s+|\s\/\s|\swith\s/i).flatMap((part) => {
    const bits = part.split(",").map((s) => s.trim()).filter(Boolean);
    if (bits.length === 2 && (!bits[0].includes(" ") || !bits[1].includes(" ") || /^\S+(\s+\p{Lu}\.?)+$/u.test(bits[1])) && !/^(jr|sr|ii|iii|phd|md)\.?$/i.test(bits[1])) return [`${bits[1]} ${bits[0]}`];
    return bits.length > 1 && bits.every((b) => b.includes(" ")) ? bits : [part.trim()];
  }).filter(Boolean);
}

/** A distinct name for every column, so two called "Notes" are both kept in the record. */
export function columnNames(header: string[], width = header.length): string[] {
  const seen = new Set<string>();
  return Array.from({ length: width }, (_, i) => {
    const name = header[i]?.trim().slice(0, 400) || `Column ${i + 1}`;
    const unique = seen.has(name) ? `${name} (column ${i + 1})` : name;
    seen.add(unique);
    return unique;
  });
}

export type Existing = Matchable & { tbr: boolean; readings: { status: ReadingStatus; endedOn: string | null; startedOn: string | null }[] };
export type Action = "new" | "add" | "skip" | "error";
export type PlannedRow = {
  /** Row in the sheet, counted from 1 as spreadsheets do. */
  row: number;
  action: Action;
  title: string;
  author: string;
  status: RowStatus;
  rating: number | null;
  ended: string | null;
  notes: string[];
  raw: Record<string, string>;
  book: BookDraft | null;
  reading: ReadingDraft | null;
  tbr: boolean;
  importKey: string;
  /** Cells that had something in them that couldn't be read, so blank here doesn't mean blank there. */
  unread: Target[];
};

export type Plan = { rows: PlannedRow[]; unknownStatuses: string[] };

export function planImport(header: string[], rows: { row: number; cells: string[] }[], options: ImportOptions, existing: Existing[], importedKeys: Set<string>): Plan {
  const seen = new Map<string, number>();
  const unknown = new Set<string>();
  const at = (t: Target) => options.mapping.indexOf(t);
  const names = columnNames(header, Math.max(header.length, ...rows.map((r) => r.cells.length)));
  const planned = rows.map(({ row, cells }): PlannedRow => {
    const cell = (t: Target) => (at(t) < 0 ? "" : (cells[at(t)] ?? ""));
    const get = (t: Target) => cell(t).trim();
    const notes: string[] = [];
    const problems: string[] = [];
    const unread: Target[] = [];
    const raw = Object.fromEntries(cells.map((c, i) => [names[i], c] as const).filter(([, c]) => c !== ""));

    const title = get("title").replace(/\s+/g, " ");
    if (!title) problems.push("No title.");
    if (title.length > 500) problems.push("The title is over 500 characters.");
    const authors = readAuthors(get("author"));
    const date = (t: "started" | "finished", label: string) => {
      const v = get(t);
      if (!v || /^(n\/?a|-+|—|\?+|unknown|tbd)$/i.test(v)) return null;
      const d = readDate(v, options.dateOrder);
      if (!d) unread.push(t);
      if (!d) notes.push(`${label} “${v}” isn’t a date I can read, so it’s left blank.`);
      return d;
    };
    let started = date("started", "Start date");
    const ended = date("finished", "Finish date");
    if (startsAfterEnd(started, ended)) {
      notes.push(`Started (${started}) after it finished (${ended}), so the start date is left blank.`);
      started = null;
      unread.push("started");
    }
    const r = readRating(get("rating"), options.ratingScale);
    if (!r) unread.push("rating");
    if (!r) notes.push(`Rating “${get("rating")}” doesn’t fit out of ${options.ratingScale}, so it’s left blank.`);
    if (r?.note) notes.push(r.note);
    const rating = r?.rating ?? null;

    let status: RowStatus;
    const word = get("status");
    const known = word ? (options.statusWords[word.toLowerCase()] ?? readStatus(word)) : null;
    if (known) status = known;
    else if (word) {
      unknown.add(word);
      problems.push(`I don’t know the status “${word}”. Say what it means above.`);
      status = "shelf";
    } else if (get("dnfReason") || get("dnfWhere")) status = "dnf";
    else if (ended || rating !== null) status = "finished";
    else if (started) status = "reading";
    else status = options.defaultStatus;
    if (!word && status !== options.defaultStatus) notes.push(`No status given; read as ${ROW_STATUSES.find((s) => s.value === status)!.label.toLowerCase()} from the other columns.`);

    const isbnText = get("isbn").replace(/^="?|"$/g, "");
    const isbn = normalizeIsbn(isbnText);
    if (isbnText && !isbn) unread.push("isbn");
    if (isbnText && !isbn) notes.push(`ISBN “${isbnText}” doesn’t check out, so it’s left blank.`);
    const pagesText = get("pages").replace(/[,\s]/g, "");
    const pages = /^\d{1,5}$/.test(pagesText) && Number(pagesText) > 0 ? Number(pagesText) : null;
    if (pagesText && !pages) unread.push("pages");
    if (pagesText && !pages) notes.push(`Page count “${get("pages")}” isn’t a number, so it’s left blank.`);
    const publishedText = get("published");
    const published = publishedText ? readDate(publishedText, options.dateOrder) : null;
    if (publishedText && !published) unread.push("published");
    if (publishedText && !published) notes.push(`Publication date “${publishedText}” isn’t a date I can read, so it’s left blank.`);
    // "The Broken Earth #2" carries its own number.
    const seriesText = /^(.*?)[\s,]*(?:#|book |vol\.? ?)(\d+(?:\.\d+)?)$/i.exec(get("series"));
    const seriesName = (seriesText ? seriesText[1] : get("series")).trim();
    const numberText = get("seriesNumber").replace(/^#|^book\s+/i, "") || seriesText?.[2] || "";
    const number = /^\d{1,4}(\.\d+)?$/.test(numberText) ? Number(numberText) : null;
    if (numberText && number === null) unread.push("seriesNumber");
    if (numberText && number === null) notes.push(`Series number “${numberText}” isn’t a number, so it’s left blank.`);
    const format = readFormat(get("format"));
    if (get("format") && !format) unread.push("format");
    if (get("format") && !format) notes.push(`Format “${get("format")}” isn’t print, ebook or audiobook, so it’s left blank.`);
    const source = readSource(get("source"));
    if (get("source") && !source) unread.push("source");
    if (get("source") && !source) notes.push(`Source “${get("source")}” isn’t one I know, so it’s left blank.`);

    const isReading = status !== "want" && status !== "shelf";
    const words = { review: cell("review"), notes: cell("notes") };
    const extras = Boolean(words.review.trim() || words.notes.trim() || rating !== null || ended || started);
    if (!isReading && extras && (known || !word)) {
      // Never drop what was written: a wanted book can't hold a review, so say so instead of losing it.
      problems.push("This row has a rating, dates or notes but its status says it hasn’t been read. Change the status, or clear them.");
    }
    if ((status === "reading" || status === "paused") && ended) notes.push("It has a finish date but isn’t finished, so that date is left blank.");

    const key = matchKey(title, authors[0]);
    const base = `${key}|${isReading ? `${started ?? ""}|${ended ?? ""}` : status}`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    const importKey = `${base}|${nth}`.slice(0, 900);

    const book: BookDraft = {
      title,
      subtitle: get("subtitle"),
      description: cell("description"),
      isbn,
      published,
      pageCount: pages,
      authors,
      primaryGenre: many(get("genre"))[0] ?? null,
      genres: many(get("genre")),
      subgenres: many(get("subgenre")),
      tropes: many(get("trope")),
      moods: many(get("mood")),
      links: [],
      series: seriesName ? [{ name: seriesName, number, kind: "main" }] : [],
    };
    const reading: ReadingDraft | null = isReading
      ? {
          status: status as ReadingStatus,
          startedOn: started,
          endedOn: status === "finished" || status === "dnf" ? ended : null,
          rating,
          review: words.review,
          notes: words.notes,
          format,
          source,
          positive: many(get("positive")),
          negative: many(get("negative")),
          ...(status === "dnf" ? { dnfReasons: many(get("dnfReason")), dnfWhere: get("dnfWhere") } : {}),
        }
      : null;
    if (status !== "dnf" && (get("dnfReason") || get("dnfWhere"))) notes.push("It says why you stopped, but its status isn’t “did not finish”, so that part is only kept in the import record.");

    const match = title ? findDuplicates({ title, author: authors[0], isbn }, existing)[0] : undefined;
    let action: Action = match ? "add" : "new";
    if (problems.length) action = "error";
    else if (importedKeys.has(importKey) && isReading) {
      action = "skip";
      notes.unshift("Already imported.");
    } else if (nth > 1 && !(options.keepRepeats && isReading)) {
      action = "skip";
      notes.unshift("The same book and dates appear earlier in this file.");
    } else if (match && !isReading && (status === "shelf" || match.tbr || match.readings.length)) {
      action = "skip";
      notes.unshift("Already on your shelf.");
    } else if (match && isReading && nth === 1 && match.readings.some((x) => x.status === status && x.endedOn === (reading!.endedOn ?? null) && (x.startedOn === started || !started))) {
      action = "skip";
      notes.unshift("You already have this reading.");
    } else if (match && isReading && (status === "reading" || status === "paused") && match.readings.some((x) => x.status === "reading" || x.status === "paused")) {
      action = "skip";
      notes.unshift("You’re already part-way through this one here.");
    } else if (match) notes.unshift("Adds to a book already on your shelf; only its blank details are filled in.");

    return { row, action, title, author: authors.join(", "), status, rating, ended, notes: [...problems, ...notes], raw, book: problems.length ? null : book, reading: problems.length ? null : reading, tbr: status === "want", importKey, unread };
  });
  return { rows: planned, unknownStatuses: [...unknown] };
}
