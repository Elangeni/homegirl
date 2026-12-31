/**
 * The Bookshelf's vocabulary and small pure rules, shared by server and browser.
 * A book (what it is) is kept apart from its readings (each time it was read).
 */
import { normalizeKey } from "../keys";

export type ReadingStatus = "reading" | "paused" | "finished" | "dnf";
/** Where a book stands overall. "want" is being on the to-be-read list, not a reading. */
export type BookState = "want" | ReadingStatus;
export type ReadingFormat = "physical" | "ebook" | "audiobook";
export type AccessKind = "physical" | "ebook" | "audiobook" | "library" | "kindle_unlimited" | "subscription" | "borrowed" | "other";
export type TermKind = "genre" | "subgenre" | "trope" | "mood" | "positive" | "negative" | "dnf_reason";
export type Aspect = "pacing" | "characters" | "world" | "magic" | "romance" | "plot" | "prose" | "feeling";
export type InstallmentKind = "main" | "novella" | "side_story";

type Option<T extends string> = { value: T; label: string };

export const STATES: Option<BookState>[] = [
  { value: "want", label: "Want to read" },
  { value: "reading", label: "Currently reading" },
  { value: "paused", label: "Paused" },
  { value: "finished", label: "Finished" },
  { value: "dnf", label: "Did not finish" },
];
export const FORMATS: Option<ReadingFormat>[] = [
  { value: "physical", label: "Print" },
  { value: "ebook", label: "Ebook" },
  { value: "audiobook", label: "Audiobook" },
];
export const ACCESS_KINDS: Option<AccessKind>[] = [
  { value: "physical", label: "Physical copy" },
  { value: "ebook", label: "Purchased ebook" },
  { value: "audiobook", label: "Purchased audiobook" },
  { value: "library", label: "Public library" },
  { value: "kindle_unlimited", label: "Kindle Unlimited" },
  { value: "subscription", label: "Other subscription" },
  { value: "borrowed", label: "Borrowed from someone" },
  { value: "other", label: "Other" },
];
export const INSTALLMENT_KINDS: Option<InstallmentKind>[] = [
  { value: "main", label: "Main installment" },
  { value: "novella", label: "Novella" },
  { value: "side_story", label: "Side story (optional)" },
];
export const ASPECTS: Option<Aspect>[] = [
  { value: "pacing", label: "Pacing" },
  { value: "characters", label: "Characters" },
  { value: "world", label: "Worldbuilding" },
  { value: "magic", label: "Magic systems" },
  { value: "romance", label: "Romance" },
  { value: "plot", label: "Plot" },
  { value: "prose", label: "Writing" },
  { value: "feeling", label: "Feeling" },
];
export const DNF_FEELINGS = [
  { value: "disliked", label: "I actively disliked it" },
  { value: "not_in_mood", label: "Just not in the mood" },
] as const;
export const REVISITS = [
  { value: "yes", label: "Yes, I’d try again" },
  { value: "maybe", label: "Maybe one day" },
  { value: "no", label: "No" },
] as const;

export const labelOf = (options: readonly { value: string; label: string }[], value: string | null | undefined) =>
  options.find((o) => o.value === value)?.label ?? "";

/** Offered the first time tags are needed; after that they're the owner's to rename or delete. */
export const STARTER_TERMS: { kind: TermKind; name: string; aspect?: Aspect }[] = [
  ...["Slow pacing", "Uninteresting plot", "Uninteresting characters", "Writing style", "Excessive romance", "Insufficient plot progression", "Repetitive storytelling", "Not in the right mood", "Other"].map(
    (name) => ({ kind: "dnf_reason" as const, name }),
  ),
  { kind: "positive", name: "Fast-paced", aspect: "pacing" },
  { kind: "positive", name: "Slow and immersive", aspect: "pacing" },
  { kind: "positive", name: "Loved the characters", aspect: "characters" },
  { kind: "positive", name: "Great banter", aspect: "characters" },
  { kind: "positive", name: "Found family", aspect: "characters" },
  { kind: "positive", name: "Rich worldbuilding", aspect: "world" },
  { kind: "positive", name: "Clever magic system", aspect: "magic" },
  { kind: "positive", name: "Soft, mysterious magic", aspect: "magic" },
  { kind: "positive", name: "Believable romance", aspect: "romance" },
  { kind: "positive", name: "Slow-burn romance", aspect: "romance" },
  { kind: "positive", name: "Gripping plot", aspect: "plot" },
  { kind: "positive", name: "Great twist", aspect: "plot" },
  { kind: "positive", name: "Beautiful writing", aspect: "prose" },
  { kind: "positive", name: "Cozy", aspect: "feeling" },
  { kind: "positive", name: "Made me cry", aspect: "feeling" },
  { kind: "negative", name: "Dragged in the middle", aspect: "pacing" },
  { kind: "negative", name: "Rushed ending", aspect: "pacing" },
  { kind: "negative", name: "Flat characters", aspect: "characters" },
  { kind: "negative", name: "Confusing world", aspect: "world" },
  { kind: "negative", name: "Too much magic lore", aspect: "magic" },
  { kind: "negative", name: "Too much romance", aspect: "romance" },
  { kind: "negative", name: "No chemistry", aspect: "romance" },
  { kind: "negative", name: "Predictable plot", aspect: "plot" },
  { kind: "negative", name: "Overwritten", aspect: "prose" },
  { kind: "negative", name: "Too bleak", aspect: "feeling" },
];

export const HOLD_STATUSES = [
  { value: "waiting", label: "Waiting" },
  { value: "ready", label: "Ready to pick up" },
  { value: "claimed", label: "Claimed" },
  { value: "canceled", label: "Cancelled" },
  { value: "expired", label: "Expired" },
];

/** Months between charges. */
export const BILLING = [
  { value: "1", label: "Every month" },
  { value: "3", label: "Every 3 months" },
  { value: "6", label: "Every 6 months" },
  { value: "12", label: "Every year" },
];

export type Term = { id: string; kind: TermKind; name: string; aspect: Aspect | null };

export type Reading = {
  id: string;
  status: ReadingStatus;
  startedOn: string | null;
  endedOn: string | null;
  progress: number | null;
  progressUnit: "page" | "percent" | null;
  rating: number | null;
  format: ReadingFormat | null;
  source: AccessKind | null;
  subscriptionId: string | null;
  dnfWhere: string | null;
  dnfFeeling: "disliked" | "not_in_mood" | null;
  dnfRevisit: "yes" | "maybe" | "no" | null;
  positive: string[];
  negative: string[];
  dnfReasons: string[];
  createdAt: string;
  /** Only loaded where they're shown. */
  review?: string | null;
  notes?: string | null;
};

export type Access = {
  id: string;
  kind: AccessKind;
  format: ReadingFormat | null;
  provider: string | null;
  subscriptionId: string | null;
  borrowedOn: string | null;
  dueOn: string | null;
  returnedOn: string | null;
  renewals: number;
  notes: string | null;
};

export type ShelfBook = {
  id: string;
  title: string;
  subtitle: string | null;
  isbn: string | null;
  published: string | null;
  pageCount: number | null;
  /** Address of the stored cover, or null when there isn't one. */
  cover: string | null;
  provider: string | null;
  providerKey: string | null;
  matchKey: string;
  addedAt: string;
  authors: string[];
  primaryGenre: string | null;
  genres: string[];
  subgenres: string[];
  tropes: string[];
  moods: string[];
  tbr: number | null;
  series: { id: string; name: string; number: number | null; kind: InstallmentKind }[];
  readings: Reading[];
  access: Access[];
};

// ---------------------------------------------------------------------------
// Dates: 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD'
// ---------------------------------------------------------------------------

export function isPartialDate(value: string): boolean {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), m[2] ? Number(m[2]) : 1, m[3] ? Number(m[3]) : 1];
  if (y < 1 || mo < 1 || mo > 12) return false;
  return d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
/** "2026", as a sheet's page is named. */
export const isYear = (name: string) => /^(19|20)\d{2}$/.test(name.trim());
export const isDay = (value: unknown): value is string => typeof value === "string" && value.length === 10 && isPartialDate(value);

/** The first and last day a partial date could mean. */
export function dateSpan(value: string): { from: string; to: string } {
  if (value.length === 10) return { from: value, to: value };
  if (value.length === 7) {
    const [y, m] = value.split("-").map(Number);
    return { from: `${value}-01`, to: `${value}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}` };
  }
  return { from: `${value}-01-01`, to: `${value}-12-31` };
}

/** True when the start is certainly after the end; '2024' and '2024-03-02' don't conflict. */
export const startsAfterEnd = (start: string | null, end: string | null) =>
  Boolean(start && end && dateSpan(start).from > dateSpan(end).to);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function formatDate(value: string | null | undefined, { short = false } = {}): string {
  if (!value) return "";
  const [y, m, d] = value.slice(0, 10).split("-");
  if (!m) return y;
  const month = short ? MONTHS[Number(m) - 1].slice(0, 3) : MONTHS[Number(m) - 1];
  return d ? `${month} ${Number(d)}, ${y}` : `${month} ${y}`;
}

/** "19:00" as "7:00 PM". */
export function formatTime(value: string): string {
  const [h, m] = value.split(":");
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "AM" : "PM"}`;
}

/** Today on this device, as YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "today", "tomorrow", "in 5 days", "3 days ago". Plain, never scolding. */
export function relativeDay(day: string, today: string): string {
  const n = daysBetween(today, day);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

// ---------------------------------------------------------------------------
// Where a book stands
// ---------------------------------------------------------------------------

/** Newest first: open reads, then by end date (blank dates last), then by when they were recorded. */
export function sortReadings<T extends Pick<Reading, "status" | "endedOn" | "createdAt">>(readings: T[]): T[] {
  const open = (r: T) => (r.status === "reading" || r.status === "paused" ? 1 : 0);
  return [...readings].sort(
    (a, b) =>
      open(b) - open(a) ||
      (b.endedOn ? dateSpan(b.endedOn).to : "").localeCompare(a.endedOn ? dateSpan(a.endedOn).to : "") ||
      b.createdAt.localeCompare(a.createdAt),
  );
}

export const openReading = (book: Pick<ShelfBook, "readings">) =>
  book.readings.find((r) => r.status === "reading" || r.status === "paused") ?? null;

/** The one status shown for a book, or null for a book that's simply on the shelf. */
export function stateOf(book: Pick<ShelfBook, "readings" | "tbr">): BookState | null {
  const open = openReading(book);
  if (open) return open.status;
  if (book.tbr !== null) return "want";
  return sortReadings(book.readings)[0]?.status ?? null;
}

/** Every status a book has: one finished before and wanted again is both. */
export function statesOf(book: Pick<ShelfBook, "readings" | "tbr">): Set<BookState> {
  const states = new Set<BookState>(book.readings.map((r) => r.status));
  if (book.tbr !== null) states.add("want");
  return states;
}

export const hasFinished = (book: Pick<ShelfBook, "readings">) => book.readings.some((r) => r.status === "finished");

/** The latest rating given; older reads keep theirs in the history. */
export const latestRating = (book: Pick<ShelfBook, "readings">) =>
  sortReadings(book.readings).find((r) => r.rating !== null)?.rating ?? null;

/** Something the owner can pick up now: a copy, a subscription, or a loan not yet returned. */
export const canReadNow = (book: Pick<ShelfBook, "access">) => book.access.some((a) => !a.returnedOn);

export const RATINGS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
export const isRating = (n: number) => RATINGS.includes(n);

// ---------------------------------------------------------------------------
// Matching: is this the same book?
// ---------------------------------------------------------------------------

/** Key for text in any script: a-z and 0-9 where there are any, otherwise the text itself. */
export const nameKey = (value: string) => normalizeKey(value.normalize("NFD").replace(/\p{M}/gu, "")) ?? value.trim().toLowerCase();

/** Title without a trailing series note or subtitle, and first author, both normalized. */
export function matchKey(title: string, author: string | null | undefined): string {
  const short = title.replace(/\s*\([^()]*\)\s*$/, "").split(/:\s/)[0] || title;
  const t = nameKey(short.replace(/^(the|an?)\s+/i, "").replace(/,\s*(the|an?)$/i, ""));
  return `${t}|${author ? nameKey(author) : ""}`;
}

/** A valid ISBN as 13 digits, or null. */
export function normalizeIsbn(value: string | null | undefined): string | null {
  const s = (value ?? "").toUpperCase().replace(/[^0-9X]/g, "");
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((n, c, i) => n + (c === "X" ? 10 : Number(c)) * (10 - i), 0);
    if (sum % 11) return null;
    const body = `978${s.slice(0, 9)}`;
    return body + check13(body);
  }
  if (/^\d{13}$/.test(s)) return check13(s.slice(0, 12)) === s[12] ? s : null;
  return null;
}
function check13(body: string): string {
  const sum = [...body].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}

export type Matchable = Pick<ShelfBook, "id" | "matchKey" | "isbn" | "provider" | "providerKey">;

/** Books already on the shelf that look like this one: same ISBN, same source record, or same title and author. */
export function findDuplicates<T extends Matchable>(
  candidate: { id?: string; title: string; author?: string | null; isbn?: string | null; provider?: string | null; providerKey?: string | null },
  shelf: T[],
): T[] {
  const key = matchKey(candidate.title, candidate.author);
  const [title, author] = key.split("|");
  const isbn = normalizeIsbn(candidate.isbn);
  return shelf.filter((b) => {
    if (b.id === candidate.id) return false;
    if (isbn && b.isbn === isbn) return true;
    if (candidate.providerKey && b.providerKey === candidate.providerKey && b.provider === candidate.provider) return true;
    const [t, a] = b.matchKey.split("|");
    if (t !== title) return false;
    // A record with no author could be this one; two different authors can't.
    return !author || !a || a === author || surname(a) === surname(author);
  });
}
const surname = (key: string) => key.split(" ").at(-1);

/** Books on the shelf that look like each other, in groups of two or more. */
export function duplicateGroups<T extends Matchable & { title: string; authors: string[] }>(books: T[]): T[][] {
  const done = new Set<string>();
  // Only books sharing a title or an identifier can match, so compare within those.
  const buckets = new Map<string, T[]>();
  for (const b of books)
    for (const k of [`t:${b.matchKey.split("|")[0]}`, b.isbn && `i:${b.isbn}`, b.providerKey && `p:${b.provider}${b.providerKey}`]) if (k) buckets.set(k, [...(buckets.get(k) ?? []), b]);
  const groups: T[][] = [];
  for (const bucket of buckets.values())
    for (const b of bucket) {
      if (done.has(b.id) || bucket.length < 2) continue;
      const twins = findDuplicates({ id: b.id, title: b.title, author: b.authors[0], isbn: b.isbn, provider: b.provider, providerKey: b.providerKey }, bucket).filter((x) => !done.has(x.id));
      if (!twins.length) continue;
      const group = [b, ...twins];
      group.forEach((x) => done.add(x.id));
      groups.push(group);
    }
  return groups;
}
