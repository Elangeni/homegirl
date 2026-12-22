import { describe, expect, it } from "vitest";
import { browse, browseHref, facets, matchesFilters, matchesText, parseBrowse, pickRandom, sortBooks, toggleFilter } from "./browse";
import { fingerprint, patternSentence } from "./fingerprint";
import { drill, groupBy, highestRated, inPeriod, insights, parsePeriod, percent, readingYears, stars } from "./insights";
import { canReadNow, dateSpan, duplicateGroups, findDuplicates, formatDate, formatTime, isPartialDate, isRating, latestRating, matchKey, normalizeIsbn, relativeDay, startsAfterEnd, stateOf, statesOf } from "./model";
import { access, book, reading } from "./test-books";

const NONE = new Set<string>();

describe("dates that may be partial", () => {
  it("accepts a year, a month or a day, and nothing impossible", () => {
    for (const d of ["2024", "2024-02", "2024-02-29"]) expect(isPartialDate(d)).toBe(true);
    for (const d of ["", "24", "2024-13", "2023-02-29", "2024-2-3", "2024-01-01T00:00"]) expect(isPartialDate(d)).toBe(false);
    expect(dateSpan("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
  });
  it("only objects to a start that's certainly after the end", () => {
    expect(startsAfterEnd("2024", "2024-03-02")).toBe(false);
    expect(startsAfterEnd("2024-03-03", "2024-03-02")).toBe(true);
    expect(startsAfterEnd(null, "2024")).toBe(false);
  });
  it("says them plainly", () => {
    expect(formatDate("2024-03-02")).toBe("March 2, 2024");
    expect(formatDate("2024-03", { short: true })).toBe("Mar 2024");
    expect(formatDate(null)).toBe("");
    expect(["00:05", "12:00", "19:30"].map(formatTime)).toEqual(["12:05 AM", "12:00 PM", "7:30 PM"]);
    expect(relativeDay("2026-01-01", "2025-12-31")).toBe("tomorrow");
    expect(relativeDay("2025-12-25", "2025-12-31")).toBe("6 days ago");
  });
});

describe("where a book stands", () => {
  it("shows an open read first, then the to-be-read list, then the latest ending", () => {
    const done = reading({ status: "finished", endedOn: "2020" });
    expect(stateOf(book("A"))).toBeNull();
    expect(stateOf(book("A", { readings: [done] }))).toBe("finished");
    expect(stateOf(book("A", { readings: [done], tbr: 1 }))).toBe("want");
    expect(stateOf(book("A", { readings: [done, reading({ status: "paused" })], tbr: 1 }))).toBe("paused");
    expect(statesOf(book("A", { readings: [done], tbr: 1 }))).toEqual(new Set(["finished", "want"]));
  });
  it("uses the latest rating given, and never zero for a missing one", () => {
    const b = book("A", { readings: [reading({ endedOn: "2020", rating: 3 }), reading({ endedOn: "2024", rating: 4.5 }), reading({ endedOn: "2025" })] });
    expect(latestRating(b)).toBe(4.5);
    expect(latestRating(book("B", { readings: [reading()] }))).toBeNull();
    expect([0, 0.5, 4.5, 5, 5.5, 3.3].map(isRating)).toEqual([false, true, true, true, false, false]);
  });
  it("keeps access apart from reading: a returned loan isn't to hand, a second copy still is", () => {
    const returned = access({ kind: "library", returnedOn: "2026-01-02" });
    expect(canReadNow(book("A", { access: [returned] }))).toBe(false);
    expect(canReadNow(book("A", { access: [returned, access({ kind: "audiobook" })] }))).toBe(true);
  });
});

describe("duplicates", () => {
  it("sees through articles, subtitles, series notes and accents", () => {
    const key = matchKey("The Hobbit", "J. R. R. Tolkien");
    expect(matchKey("Hobbit, The", "J. R. R. Tolkien")).toBe(key);
    expect(matchKey("The Hobbit: There and Back Again", "J. R. R. Tolkien")).toBe(key);
    expect(matchKey("The Hobbit (Middle-earth, #0)", "J. R. R. Tolkien")).toBe(key);
    expect(matchKey("Café", "Zoë")).toBe(matchKey("Cafe", "Zoe"));
  });
  it("normalizes an ISBN and refuses a wrong one", () => {
    expect(normalizeIsbn("0-306-40615-2")).toBe("9780306406157");
    expect(normalizeIsbn("978-0-306-40615-7")).toBe("9780306406157");
    expect(normalizeIsbn("9780306406158")).toBeNull();
    expect(normalizeIsbn("")).toBeNull();
  });
  it("matches by ISBN, source record or title, but not two authors of the same title", () => {
    const shelf = [book("Persuasion", { authors: ["Jane Austen"], isbn: "9780306406157" }), book("Home", { authors: ["Toni Morrison"], provider: "openlibrary", providerKey: "/works/OL1W" })];
    expect(findDuplicates({ title: "Something Else", isbn: "0306406152" }, shelf)).toEqual([shelf[0]]);
    expect(findDuplicates({ title: "X", provider: "openlibrary", providerKey: "/works/OL1W" }, shelf)).toEqual([shelf[1]]);
    expect(findDuplicates({ title: "Home", author: "Marilynne Robinson" }, shelf)).toEqual([]);
    expect(findDuplicates({ title: "Home", author: null }, shelf)).toEqual([shelf[1]]);
    expect(findDuplicates({ id: shelf[1].id, title: "Home", author: "Toni Morrison" }, shelf)).toEqual([]);
  });
  it("groups each repeated book once", () => {
    const [a, b, c] = [book("Emma", { authors: ["Jane Austen"] }), book("Emma", { authors: ["Jane Austen"] }), book("Circe")];
    expect(duplicateGroups([a, b, c])).toEqual([[a, b]]);
  });
});

describe("browsing", () => {
  const books = [
    book("The Zebra", { genres: ["Fantasy", "Romance"], authors: ["Ann Zed"], readings: [reading({ endedOn: "2024-02", rating: 4, format: "ebook" })] }),
    book("Apple", { genres: ["Fantasy"], authors: ["Bo Ames"], tbr: 2, access: [access({ kind: "library", format: "audiobook" })] }),
    book("Mango", { genres: ["Horror"], subgenres: ["Gothic"], tbr: 1, isbn: "9780306406157" }),
  ];
  it("round-trips a state through the address, and falls back to remembered choices", () => {
    const state = parseBrowse({ q: "x", genre: ["Fantasy", "Horror"], view: "table", sort: "title", page: "3" });
    const back = parseBrowse(Object.fromEntries([...new URL(browseHref("http://x/l", state, { page: 3 })).searchParams.keys()].map((k) => [k, new URL(browseHref("http://x/l", state, { page: 3 })).searchParams.getAll(k)])));
    expect(back).toEqual(state);
    expect(parseBrowse({}, { view: "table", sort: "rating" })).toMatchObject({ view: "table", sort: "rating" });
    expect(parseBrowse({ sort: "nonsense", page: "-4" })).toMatchObject({ sort: "added", page: 1 });
    // Choosing the default has to be sayable, or a remembered choice would win.
    expect(browseHref("/l", { ...state, q: "", filters: {} }, { view: "gallery" })).toContain("view=gallery");
  });
  it("widens within a filter and narrows across filters", () => {
    const hit = (f: Parameters<typeof matchesFilters>[1]) => books.filter((b) => matchesFilters(b, f, NONE)).map((b) => b.title);
    expect(hit({ genre: ["Romance", "Horror"] })).toEqual(["The Zebra", "Mango"]);
    expect(hit({ genre: ["Fantasy"], status: ["want"] })).toEqual(["Apple"]);
    expect(hit({ year: ["2024"] })).toEqual(["The Zebra"]);
    expect(hit({ rating: ["unrated"] })).toEqual(["Apple", "Mango"]);
    expect(hit({ format: ["audiobook"], source: ["library"] })).toEqual(["Apple"]);
    expect(books.filter((b) => matchesFilters(b, { available: ["hold"] }, new Set([books[2].id]))).map((b) => b.title)).toEqual(["Mango"]);
  });
  it("counts each choice against the other filters, and keeps a chosen one that finds nothing", () => {
    const f = facets(books, { genre: ["Fantasy"], subgenre: ["Gothic"] }, NONE);
    expect(f.find((x) => x.key === "subgenre")!.options).toEqual([{ value: "Gothic", label: "Gothic", count: 0 }]);
    expect(f.find((x) => x.key === "genre")!.options.map((o) => o.value)).toContain("Horror");
    expect(toggleFilter({ genre: ["Fantasy"] }, "genre", "Fantasy")).toEqual({});
  });
  it("searches titles, people, tags and ISBNs", () => {
    expect(books.filter((b) => matchesText(b, "ames fantasy")).map((b) => b.title)).toEqual(["Apple"]);
    expect(books.filter((b) => matchesText(b, "978-0-306-40615-7")).map((b) => b.title)).toEqual(["Mango"]);
  });
  it("sorts without counting 'The', and puts unrated books last", () => {
    expect(sortBooks(books, "title").map((b) => b.title)).toEqual(["Apple", "Mango", "The Zebra"]);
    expect(sortBooks(books, "rating")[0].title).toBe("The Zebra");
    expect(sortBooks(books, "tbr").map((b) => b.title)).toEqual(["Mango", "Apple", "The Zebra"]);
  });
  it("splits long lists into pages and never lands past the end", () => {
    const many = Array.from({ length: 61 }, (_, i) => book(`Book ${i}`));
    expect(browse(many, parseBrowse({ page: "99" }), NONE)).toMatchObject({ page: 2, pages: 2, matched: 61 });
  });
  it("picks one at random, or nothing from nothing", () => {
    expect(pickRandom(["a", "b", "c"], () => 0.5)).toBe("b");
    expect(pickRandom(["a"], () => 1)).toBe("a");
    expect(pickRandom([])).toBeNull();
  });
});

describe("insights", () => {
  const reread = book("Reread", { genres: ["Fantasy", "Romance"], readings: [reading({ endedOn: "2023", rating: 3 }), reading({ startedOn: "2024-05-01", endedOn: "2024-05-09", rating: 5 })] });
  const dnf = book("Dropped", { genres: ["Fantasy"], readings: [reading({ status: "dnf", endedOn: "2024-06", dnfReasons: ["Slow pacing", "Writing style"], dnfFeeling: "not_in_mood" })] });
  const undated = book("Undated", { genres: ["Horror"], readings: [reading({ rating: 4 })] });
  const open = book("Open", { readings: [reading({ status: "reading", startedOn: "2024-12-01" })] });
  const books = [reread, dnf, undated, open];

  it("reads a period from the address, and ignores a backwards one", () => {
    expect(parsePeriod({ year: "2024" })).toEqual({ kind: "year", year: "2024" });
    expect(parsePeriod({ from: "2024-02-01", to: "2024-01-01" })).toEqual({ kind: "all" });
    expect(inPeriod("2023", { kind: "range", from: "2023-03-01", to: "2023-03-31" })).toBe(false);
    expect(inPeriod("2023-03", { kind: "range", from: "2023-03-01", to: "2023-03-31" })).toBe(true);
    expect(inPeriod(null, { kind: "all" })).toBe(true);
    expect(inPeriod(null, { kind: "year", year: "2023" })).toBe(false);
  });
  it("counts readings, leaves unrated and open ones out of averages and completion", () => {
    const all = insights(books, { kind: "all" });
    expect(all).toMatchObject({ finished: 3, uniqueBooks: 2, rereads: 1, dnf: 1, started: 2, average: 4, rated: 3, unrated: 1, completion: 0.75, undated: 1, feelings: { disliked: 0, notInMood: 1 } });
    expect(all.genres.find((g) => g.name === "Fantasy")).toMatchObject({ finished: 2, dnf: 1, rated: 2, average: 4, completion: 2 / 3 });
    expect(all.reasons.map((r) => r.name)).toEqual(["Slow pacing", "Writing style"]);
  });
  it("puts each reading in the year it ended", () => {
    const y = insights(books, { kind: "year", year: "2024" });
    expect(y).toMatchObject({ finished: 1, dnf: 1, average: 5, started: 2 });
    expect(y.activity.points).toHaveLength(12);
    expect(y.activity.points[4]).toMatchObject({ label: "May", count: 1 });
    expect(insights(books, { kind: "year", year: "2023" }).activity.vague).toBe(1);
    expect(readingYears(books)).toEqual(["2024", "2023"]);
  });
  it("says nothing rather than zero when there's nothing", () => {
    expect(insights([], { kind: "all" })).toMatchObject({ finished: 0, average: null, completion: null });
    expect([percent(null), percent(0.666), stars(null), stars(4), stars(4.25)]).toEqual(["—", "67%", "—", "4.0", "4.25"]);
  });
  it("ranks by rating only with enough ratings, apart from what's read most", () => {
    const many = [1, 2, 3, 4].map((i) => book(`F${i}`, { genres: ["Fantasy"], readings: [reading({ rating: 3 })] }));
    const few = [1, 2, 3].map((i) => book(`H${i}`, { genres: ["Horror"], readings: [reading({ rating: 5 })] }));
    const one = book("P", { genres: ["Poetry"], readings: [reading({ rating: 5 })] });
    const groups = insights([...many, ...few, one], { kind: "all" }).genres;
    expect(groups[0].name).toBe("Fantasy");
    expect(highestRated(groups).map((g) => g.name)).toEqual(["Horror", "Fantasy"]);
  });
  it("opens a bar to exactly the readings it counted", () => {
    const all = insights(books, { kind: "all" });
    expect(drill(all.ended, "genre", "Fantasy")).toHaveLength(3);
    expect(drill(all.ended, "when", "2024")).toHaveLength(1);
    expect(drill(all.ended, "reason", "Slow pacing")[0].book.title).toBe("Dropped");
    expect(groupBy(all.ended, () => ["Same", "Same"])[0].finished).toBe(3);
  });
});

describe("fingerprint", () => {
  const rated = (genre: string, ratings: (number | null)[], status: "finished" | "dnf" = "finished") => ratings.map((rating, i) => book(`${genre} ${i} ${status}`, { authors: [`${genre} ${i}`], genres: [genre], readings: [reading({ rating, status })] }));

  it("calls a pattern strong only with enough books and a clear difference", () => {
    const f = fingerprint([...rated("Fantasy", [5, 5, 5, 4.5, 5, 5]), ...rated("Horror", [2, 2, 2])], []);
    expect(f.patterns.find((p) => p.name === "Fantasy")).toMatchObject({ kind: "enjoy", strength: "strong", rated: 6 });
    expect(f.patterns.find((p) => p.name === "Horror")).toMatchObject({ strength: "tentative" });
    expect(patternSentence(f.patterns.find((p) => p.name === "Fantasy")!)).toMatch(/4\.9 stars on average, .* above your average \(6 ratings\)/);
  });
  it("finds a genre read often but rarely loved, and one tried once and loved", () => {
    const f = fingerprint([...rated("Romance", [2, 2, 2.5, 2, 2]), ...rated("Mystery", [4, 4, 4, 4, 4]), ...rated("Poetry", [5])], []);
    expect(f.patterns.find((p) => p.name === "Romance")!.kind).toBe("often_not_loved");
    expect(f.patterns.find((p) => p.name === "Poetry")).toMatchObject({ kind: "rare_but_loved", strength: "tentative" });
  });
  it("notices what gets put down without needing a rating", () => {
    const f = fingerprint([...rated("Thriller", [null, null], "dnf"), ...rated("Thriller", [null])], []);
    expect(f.patterns).toEqual([expect.objectContaining({ kind: "abandon", dnf: 2, finished: 1, average: null })]);
    expect(f.average).toBeNull();
    expect(f.ready).toBe(false);
  });
  it("leaves out what the owner dismissed, and groups their tags by aspect", () => {
    const books = rated("Fantasy", [5, 5, 5]).concat(rated("Horror", [2, 2, 2]));
    books[0].readings[0].positive = ["great banter"];
    const key = fingerprint(books, []).patterns.find((p) => p.name === "Fantasy")!.key;
    const f = fingerprint(books, [{ kind: "positive", name: "great banter", aspect: "characters" }], new Set([key]));
    expect(f.patterns.some((p) => p.name === "Fantasy")).toBe(false);
    expect(f.aspects).toEqual([{ aspect: "characters", liked: [{ name: "great banter", bookIds: [books[0].id] }], disliked: [] }]);
  });
});
