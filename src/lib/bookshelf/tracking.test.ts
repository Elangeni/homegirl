import { describe, expect, it } from "vitest";
import { freshPicks, leadsFor, shelfCandidates, shelfReason, shuffle } from "./discovery";
import { confidentMatch, refreshPayload } from "./enrich";
import { readingLog } from "./export";
import { guessMapping, type Target } from "./import/plan";
import type { Match, Details } from "./providers";
import { activeSeries, completionStats, viewSeries } from "./series";
import { addMonths, chargesUntil, money, nextRenewal, subscriptionStats } from "./subscriptions";
import { suggestInstallments } from "./suggestions";
import { buildDigest, groundClaims, synthesisCap, synthesisFromEnv, synthesize } from "./synthesis";
import { access, book, entry, reading, series, subscription } from "./test-books";

const TODAY = "2026-06-15";
const mapOf = (books: ReturnType<typeof book>[]) => new Map(books.map((b) => [b.id, b]));

describe("series", () => {
  const one = book("One", { readings: [reading({ rating: 4 })] });
  const two = book("Two", { readings: [reading({ rating: 5 })] });
  const listed = [entry({ bookId: one.id, number: 1 }), entry({ bookId: two.id, number: 2 })];
  const view = (entries: ReturnType<typeof entry>[], s = {}) => viewSeries(series(entries, s), mapOf([one, two]), TODAY);

  it("tells caught up from completed", () => {
    expect(view(listed, { publication: "ongoing" }).status).toBe("caught_up");
    expect(view(listed, { publication: "unknown" }).status).toBe("caught_up");
    expect(view(listed, { publication: "complete" }).status).toBe("completed");
  });
  it("doesn't count a book that isn't out yet, or offer it as next", () => {
    const v = view([...listed, entry({ title: "Three", number: 3, releaseDate: "2027" })], { publication: "ongoing" });
    expect(v).toMatchObject({ status: "caught_up", released: 2, finished: 2, next: null });
    expect(v.installments[2].state).toBe("upcoming");
    expect(view([...listed, entry({ title: "Three", number: 3, releaseDate: "2027" })], { publication: "complete" }).status).toBe("caught_up");
  });
  it("finds the next unread main installment; side stories don't hold anything up", () => {
    const v = view([listed[0], entry({ title: "Novella", number: 1.5, kind: "novella" }), entry({ title: "Next", number: 2 })]);
    expect(v.next!.label).toBe("Next");
    expect(view([...listed, entry({ title: "Side", kind: "side_story" })], { publication: "complete" }).status).toBe("completed");
  });
  it("keeps an abandoned series abandoned, and never invents an average", () => {
    const v = view([listed[0], entry({ title: "Next", number: 2 })], { statusChoice: "abandoned" });
    expect(v.status).toBe("abandoned");
    expect(activeSeries([v])).toEqual([]);
    expect(viewSeries(series([entry({ title: "X" })]), new Map(), TODAY)).toMatchObject({ status: "want_to_start", averageRating: null, rated: 0 });
    expect(completionStats([v, view(listed, { publication: "complete" })])).toMatchObject({ total: 2, started: 2, completed: 1, abandoned: 1 });
  });
  it("suggests only what's missing, and leaves a hand-set date alone", () => {
    const s = series([entry({ title: "First", number: 1, releaseDate: "2020" }), entry({ title: "Second" })]);
    const found = [{ title: "First", number: 1, releaseDate: "2020-05-01", url: "u" }, { title: "Second", number: 2, releaseDate: null, url: "u" }, { title: "Third", number: 3, releaseDate: "2027", url: "u" }];
    const got = suggestInstallments(s, new Map(), found);
    expect(got.map((g) => [g.entryId, g.title])).toEqual([[s.entries[1].id, "Second"], [null, "Third"]]);
    expect(got[1].change).toBe("Add it to the list, as number 3, released 2027");
  });
});

describe("subscriptions", () => {
  const promo = { id: "p1", startsOn: "2026-01-31", amount: 0.99, coversMonths: 3, promotional: true };
  const usual = { id: "p2", startsOn: "2026-04-01", amount: 11.99, coversMonths: null, promotional: false };
  it("keeps to the end of short months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
  });
  it("charges a promotion once for the months it covers, then the regular price", () => {
    const s = subscription({ prices: [promo, usual] });
    expect(chargesUntil(s, TODAY)).toEqual([
      { on: "2026-01-31", amount: 0.99, promotional: true },
      { on: "2026-04-30", amount: 11.99, promotional: false },
      { on: "2026-05-31", amount: 11.99, promotional: false },
    ]);
    expect(nextRenewal(s, TODAY)).toBe("2026-06-30");
  });
  it("works out cost per finished book, and stays quiet when it can't", () => {
    const s = subscription({ prices: [promo, usual] });
    const books = [book("A", { readings: [reading({ subscriptionId: s.id }), reading({ subscriptionId: s.id, status: "dnf" }), reading()] })];
    expect(subscriptionStats(s, books, TODAY)).toMatchObject({ spent: 24.97, finished: 1, abandoned: 1, costPerFinished: 24.97, currentPrice: 11.99 });
    expect(subscriptionStats(s, [], TODAY).costPerFinished).toBeNull();
    expect(subscriptionStats({ ...s, prices: [usual] }, books, TODAY)).toMatchObject({ unpriced: 3, costPerFinished: null });
    expect(money(24.97, "USD")).toBe("$24.97");
  });
  it("stops at cancellation and has no renewal after it", () => {
    const s = subscription({ prices: [promo, usual], canceledOn: "2026-05-31" });
    expect(chargesUntil(s, TODAY)).toHaveLength(2);
    expect(subscriptionStats(s, [], TODAY)).toMatchObject({ active: false, renewsOn: null });
  });
  it("rolls a renewal date set by hand forward", () => {
    expect(nextRenewal(subscription({ renewsOn: "2026-02-10" }), TODAY)).toBe("2026-07-10");
  });
});

describe("blind discovery", () => {
  const cover = "/c.jpg";
  const all = { genre: "", subgenre: "", mood: "", again: false };
  it("deals only books not finished, not open and not turned away", () => {
    const wanted = book("Wanted", { cover, tbr: 1, genres: ["Fantasy"] });
    const done = book("Done", { cover, readings: [reading()] });
    const open = book("Open", { cover, readings: [reading({ status: "reading" })] });
    const no = book("No", { cover });
    const dropped = book("Dropped", { cover, readings: [reading({ status: "dnf" })] });
    const maybe = book("Maybe", { cover, readings: [reading({ status: "dnf", dnfRevisit: "maybe" })] });
    const books = [wanted, done, open, no, dropped, maybe, book("No cover")];
    const away = new Set([`book:${no.id}`]);
    expect(shelfCandidates(books, all, away)).toEqual([wanted, maybe]);
    expect(shelfCandidates(books, { ...all, genre: "Fantasy" }, away)).toEqual([wanted]);
    expect(shelfCandidates(books, { ...all, again: true }, away)).toEqual([wanted, done, no, dropped, maybe]);
    expect(shelfReason({ ...wanted, access: [access({ kind: "library" })] })).toBe("It’s on your to-be-read list, and you have it: public library.");
  });
  it("follows the filters, then the fingerprint, then the shelf, then a wide net", () => {
    const pattern = { key: "k", kind: "enjoy" as const, trait: "genre", name: "Horror", strength: "strong" as const, rated: 6, average: 4.5, lift: 1, finished: 6, dnf: 0, bookIds: [] };
    expect(leadsFor({ genre: "Mystery", subgenre: "", mood: "" }, [pattern], []).map((l) => l.subject)).toEqual(["mystery"]);
    expect(leadsFor(all, [pattern], [])[0]).toEqual({ subject: "horror", reason: "Your horror books average 4.5 stars across 6 ratings." });
    expect(leadsFor(all, [], [book("A", { genres: ["Poetry"] })])[0].subject).toBe("poetry");
    expect(leadsFor(all, [], [])).toHaveLength(3);
  });
  it("skips what's owned, added, saved or dismissed, and shows seen ones last", () => {
    const m = (key: string, title: string): Match => ({ provider: "openlibrary", key, title, subtitle: null, authors: ["A Writer"], published: null, pageCount: null, cover: "https://covers.openlibrary.org/b/id/1-M.jpg" });
    const found = [m("1", "Owned"), m("2", "Seen"), m("3", "New"), m("4", "Dismissed"), m("3", "New"), { ...m("5", "Bare"), cover: null }].map((match) => ({ match, reason: "" }));
    const shelf = [book("Owned", { authors: ["A Writer"] })];
    const states = new Map([["openlibrary:2", "shown"], ["openlibrary:4", "dismissed"]]);
    expect(freshPicks(found, shelf, states, false).map((c) => c.key)).toEqual(["openlibrary:3", "openlibrary:2"]);
    expect(freshPicks(found, shelf, states, true).map((c) => c.key).sort()).toEqual(["openlibrary:2", "openlibrary:3", "openlibrary:4"]);
  });
  it("shuffles without losing anything", () => {
    expect(shuffle([1, 2, 3, 4], () => 0).sort()).toEqual([1, 2, 3, 4]);
  });
});

describe("filling in details", () => {
  const details: Details = { provider: "openlibrary", key: "k", title: "T", subtitle: "S", authors: ["A"], published: "2020", pageCount: 100, cover: null, isbn: null, description: "Theirs", genres: ["Fantasy"], subgenres: [], tropes: [], series: null, link: { label: "Open Library", url: "https://openlibrary.org/works/k" } };
  const mine = { subtitle: null, description: null, isbn: null, published: "2019", pageCount: null, genres: ["Horror"], subgenres: [], tropes: [], series: [], links: [], manualFields: [] as string[] };
  it("never touches a field the owner set, blank ones included, or a title or author", () => {
    const p = refreshPayload({ ...mine, manualFields: ["description", "published"] } as Parameters<typeof refreshPayload>[0], details);
    expect(p).toEqual({ subtitle: "S", page_count: 100, links: [details.link] });
  });
  it("only trusts a single exact match", () => {
    expect(confidentMatch("T", "A", [details])).toBe(details);
    expect(confidentMatch("T", "A", [details, details])).toBeNull();
    expect(confidentMatch("T", undefined, [details])).toBeNull();
    expect(confidentMatch("T", "B", [details])).toBeNull();
  });
});

describe("the reading log", () => {
  it("has a row per reading, keeps words exactly, and reads back into the importer", () => {
    const b = book("Emma", { authors: ["Jane Austen"], genres: ["Classics", "Romance"], readings: [reading({ endedOn: "2020", rating: 4.5, review: 'Said "wow",\n  twice' }), reading({ status: "dnf", dnfReasons: ["Slow pacing"] })] });
    const csv = readingLog([b, book("Unread", { tbr: 1 })]);
    expect(csv).toContain('"Said ""wow"",\n  twice"');
    expect(csv.match(/^Emma,/gm)).toHaveLength(2);
    expect(csv).toMatch(/^Unread,,Test Author,Want to read/im);
    const mapping = guessMapping(csv.split("\r\n")[0].replace(/"/g, "").split(","));
    for (const t of ["title", "author", "status", "rating", "started", "finished", "genre", "subgenre", "series", "seriesNumber", "format", "source", "review", "notes", "positive", "negative", "dnfReason", "dnfWhere", "isbn", "pages"] as Target[]) expect(mapping).toContain(t);
  });
});

describe("Claude's closer reading", () => {
  const books = [1, 2, 3].map((i) => book(`Book ${i}`, { readings: [reading({ rating: 4, review: `I loved the slow magic of number ${i}.` })] }));
  it("keeps only claims with real books and real quotes, and calls few books tentative", () => {
    const { sources } = buildDigest(books, []);
    const claim = (statement: string, evidence: { book: string; quote: string | null }[]) => ({ theme: "pacing" as const, statement, strength: "strong" as const, evidence });
    const got = groundClaims({ patterns: [
      claim("You like slow magic.", [{ book: "B1", quote: "slow magic" }, { book: "[B2]", quote: "made up words" }, { book: "B3", quote: null }]),
      claim("Two books only.", [{ book: "B1", quote: null }, { book: "B2", quote: null }]),
      claim("Invented.", [{ book: "B99", quote: "slow magic" }]),
    ] }, sources);
    expect(got.map((c) => [c.statement, c.strength])).toEqual([["You like slow magic.", "strong"], ["Two books only.", "tentative"]]);
    expect(got[0].evidence.map((e) => e.quote)).toEqual(["slow magic", null, null]);
  });
  it("changes its fingerprint of the history only when the history or corrections change", () => {
    const base = buildDigest(books, []).hash;
    expect(buildDigest([...books].reverse(), []).hash).toBe(buildDigest([...books].reverse(), []).hash);
    expect(buildDigest(books, [{ claimKey: "k", claim: "Wrong", verdict: "dismissed", correction: null }]).hash).not.toBe(base);
    expect(buildDigest([book("Unrated", { readings: [reading()] })], []).used).toBe(0);
  });
  it("is off without a key, and asks nothing", async () => {
    const before = { ...process.env };
    delete process.env.ANTHROPIC_API_KEY;
    process.env.BOOKSHELF_AI_MONTHLY_CAP_USD = "nonsense";
    expect(synthesisFromEnv()).toBeNull();
    expect(synthesisCap()).toBe(2);
    process.env.BOOKSHELF_AI_MONTHLY_CAP_USD = "0";
    expect(synthesisCap()).toBe(0);
    process.env = before;
    const untouched = new Proxy({}, { get: () => { throw new Error("no database call expected"); } }) as never;
    expect(await synthesize(untouched, books, { call: null, capUsd: 2 })).toMatchObject({ ok: false, error: expect.stringContaining("ANTHROPIC_API_KEY") });
  });
});
