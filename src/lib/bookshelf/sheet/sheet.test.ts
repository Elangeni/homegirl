import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readRating } from "../import/plan";
import { overview } from "../insights";
import { book, reading } from "../test-books";
import { accountFromEnv, parseSheetLink, readSpreadsheet } from "./google";
import { decide, findReading, mergeBook, mergeReading, pagesToSync, pairRows, readPage, valuesOf, type Link, type SheetSettings } from "./merge";

const HEADER = ["", "Title", "Author", "Genre", "Subgenre", "Status", "Rating", "Date Finished", "Thoughts"];
const settings: SheetSettings = {
  headerRow: 2,
  columns: { Title: "title", Author: "author", Genre: "genre", Subgenre: "subgenre", Status: "status", Rating: "rating", "Date Finished": "finished", Thoughts: "review" },
  ratingScale: 5, dateOrder: "mdy", defaultStatus: "finished", statusWords: {}, keepRepeats: false,
};
const page = (name: string, rows: string[][], header = HEADER) => ({ tabId: Number(name) || 1, name, rows: [[], header, ...rows] });
const line = (title: string, status = "Read", rating = "", finished = "", thoughts = "", author = "Ann Writer") => ["", title, author, "Fantasy", "Epic", status, rating, finished, thoughts];
const read = (name: string, rows: string[][], header?: string[]) => {
  const r = readPage(page(name, rows, header), settings);
  if (!r.ok) throw new Error(r.error);
  return r.rows.map((row) => {
    const v = valuesOf(row, settings);
    if (!v.ok) throw new Error(v.error);
    return { row, values: v.value };
  });
};
const linkFor = ({ row, values }: ReturnType<typeof read>[number], id = row.title): Link => ({ rowKey: `${id}-${row.page}-${row.row}`, page: row.page, rowNumber: row.row, bookId: id, readingId: id, base: values, raw: row.raw, message: null });

describe("reading a page", () => {
  it("dates an undated ending to the page's year, and nothing else", () => {
    const rows = read("2026", [line("A", "DNF", "1 ★"), line("B", "Read", "", "2026-10-15"), line("C", "Reading"), line("D", "Read", "", "sometime")]);
    expect(rows.map((r) => r.values.reading!.endedOn)).toEqual(["2026", "2026-10-15", null, undefined]);
    expect(read("Books", [line("A", "DNF")])[0].values.reading!.endedOn).toBeNull();
  });

  it("reads half a star as half a star", () => {
    expect(["½ ★", "★½", "4.5 ★", "1½ ★", "★★★"].map((s) => readRating(s, 5)?.rating)).toEqual([0.5, 1.5, 4.5, 1.5, 3]);
  });

  it("stops at a missing column instead of treating it as emptied", () => {
    const r = readPage(page("2027", [line("A")], HEADER.map((h) => (h === "Rating" ? "Stars!" : h))), settings);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("“Rating”") });
    expect(readPage({ tabId: 1, name: "2027", rows: [] }, settings)).toEqual({ ok: true, rows: [] });
  });

  it("finds the column names after a line is added above them or they're reordered", () => {
    const flipped = [...HEADER].reverse();
    const r = readPage({ tabId: 1, name: "2026", rows: [[], ["My books"], [], flipped, [...line("A", "Read", "4 ★")].reverse()] }, settings);
    expect(r.ok && r.rows[0]).toMatchObject({ title: "A", rating: 4 });
  });

  it("covers every year once a year is chosen, and one page otherwise", () => {
    const tabs = [{ tabId: 0, name: "Reading Tracker" }, { tabId: 5, name: "2026" }, { tabId: 9, name: "2027" }];
    expect(tabs.filter(pagesToSync(tabs[1])).map((t) => t.name)).toEqual(["2026", "2027"]);
    expect(tabs.filter(pagesToSync(tabs[0])).map((t) => t.name)).toEqual(["Reading Tracker"]);
  });
});

describe("telling rows apart", () => {
  it("follows rows that were sorted, moved to another year or retitled", () => {
    const before = read("2026", [line("A", "Read", "4", "2026-01-02"), line("B", "Reading"), line("Teh C", "Read", "3", "2026-03-04", "Loved it")]);
    const links = before.map((b) => linkFor(b));
    const now = [...read("2026", [line("The C", "Read", "3", "2026-03-04", "Loved it"), line("A", "Read", "5", "2026-01-02")]), ...read("2027", [line("B", "Read", "4", "2027-01-05")])];
    const pairs = pairRows(now, links, settings);
    expect(now.map((n) => pairs.get(n.row)?.bookId)).toEqual(["Teh C", "A", "B"]);
  });

  it("keeps rereads apart by date, and a new row new", () => {
    const [first] = read("2026", [line("A", "Read", "4", "2026-01-02")]);
    const now = read("2026", [line("A", "Read", "5", "2026-11-01"), line("A", "Read", "4", "2026-01-02"), line("Z", "Read", "4", "2026-02-02")]);
    const pairs = pairRows(now, [linkFor(first)], settings);
    expect(now.map((n) => pairs.has(n.row))).toEqual([false, true, false]);
  });

  it("doesn't join different books that merely share a status and genre", () => {
    const [old] = read("2026", [line("Gone", "Read")]);
    const now = read("2026", [line("New", "Read")]);
    expect(pairRows(now, [linkFor(old)], settings).size).toBe(0);
  });

  it("matches what's already on the shelf only when it's clearly the same reading", () => {
    const done = reading({ endedOn: "2025-05-05" });
    const open = reading({ status: "reading" });
    expect(findReading([done], { status: "finished", endedOn: "2025-05-05" }, false)).toBe(done);
    expect(findReading([done], { status: "finished", endedOn: "2026" }, true)).toBeNull();
    expect(findReading([open], { status: "finished", endedOn: "2026-01-01" }, true)).toBe(open);
    expect(findReading([open], { status: "finished", endedOn: "2020" }, false)).toBeNull();
  });
});

describe("which side wins", () => {
  it("writes the sheet's changes, keeps hand edits, and leaves the rest", () => {
    const d = (base: unknown, current: unknown, sheet: unknown, automated = false) => decide({ known: true, base, current, sheet, automated });
    expect(d(4, 4, 5)).toBe("write");
    expect(d(4, 4, null)).toBe("write");
    expect(d(4, 3, 4)).toBe("same");
    expect(d(4, 3, 5)).toBe("keep");
    expect(d(4, null, 5)).toBe("keep");
    expect(d(null, 300, 310, true)).toBe("write");
    expect(decide({ known: false, base: undefined, current: null, sheet: 4 })).toBe("write");
    expect(decide({ known: false, base: undefined, current: 3, sheet: 4 })).toBe("keep");
    expect(d(["Fantasy", "Epic"], ["epic", "fantasy"], ["Fantasy", "Epic"])).toBe("same");
  });

  it("never gives an open reading an end date the owner's own status contradicts", () => {
    const base = { status: "finished" as const, endedOn: null, rating: null };
    const m = mergeReading(reading({ status: "reading" }), { status: "finished", endedOn: "2026-01-01", rating: 4 }, base);
    expect(m.patch).toEqual({ rating: 4 });
    expect(m.kept).toEqual(["finish date"]);
  });

  it("changes only the sheet's own series on a book that has others", () => {
    const b = { ...book("A", { series: [{ id: "1", name: "Saga", number: 1, kind: "main" }, { id: "2", name: "Universe", number: 7, kind: "side_story" }] }), manualFields: ["series"] };
    expect(mergeBook(b, { series: { name: "Saga", number: 2 } }, { series: { name: "Saga", number: 1 } }).patch.series).toEqual([{ name: "Universe", number: 7, kind: "side_story" }, { name: "Saga", number: 2, kind: "main" }]);
  });
});

describe("the overview", () => {
  const b = (title: string, subgenre: string, status: "finished" | "dnf", rating: number, endedOn = "2026") => book(title, { genres: ["Fantasy"], subgenres: [subgenre], readings: [reading({ status, rating, endedOn })] });
  it("matches the tracker's own arithmetic", () => {
    const o = overview([b("A", "Cozy", "finished", 3), b("B", "Dark", "finished", 4.5), b("C", "Dark", "dnf", 1), b("D", "Cozy", "dnf", 2.5), book("E", { readings: [reading({ status: "reading" })] })], "2026");
    expect(o).toMatchObject({ year: "2026", total: 5, finished: 2, open: 1, dnf: 2, average: 2.75, fiveStar: 0, subgenres: [{ name: "Cozy", count: 2 }, { name: "Dark", count: 2 }] });
    expect(o.bands.map((x) => x.count)).toEqual([1, 0, 2, 0, 1]);
  });
  it("shows last year until the new one has something in it", () => {
    expect(overview([b("A", "Cozy", "finished", 3)], "2027")).toMatchObject({ year: "2026", total: 1 });
  });
});

describe("Google Sheets", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const ID = "x".repeat(44);
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const account = { email: "robot@example.com", key: privateKey };
  const answer = (respond: (url: string) => [number, unknown]) => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const [status, body] = url.includes("oauth2") ? [200, { access_token: "t" }] : respond(url);
      return new Response(JSON.stringify(body), { status });
    });
    return urls;
  };

  it("takes only a Google Sheets link", () => {
    expect(parseSheetLink(` https://docs.google.com/spreadsheets/d/${ID}/edit?pli=1&gid=0#gid=0`)).toBe(ID);
    expect(parseSheetLink(`https://docs.google.com/spreadsheets/u/1/d/${ID}/edit`)).toBe(ID);
    expect(parseSheetLink(`https://evil.example/docs.google.com/spreadsheets/d/${ID}/edit`)).toBeNull();
    expect(accountFromEnv("not json")).toBeNull();
    expect(accountFromEnv(JSON.stringify({ client_email: "a", private_key: "b\\nc" }))).toEqual({ email: "a", key: "b\nc" });
  });

  it("reads the wanted pages by name", async () => {
    const urls = answer((url) =>
      url.includes("values:batchGet")
        ? [200, { valueRanges: [{ values: [["Title"], ["Bob's", 4]] }] }]
        : [200, { properties: { title: "Tracker" }, sheets: [{ properties: { sheetId: 0, title: "Overview" } }, { properties: { sheetId: 5, title: "It's 2026" } }, { properties: { sheetId: 6, title: "Chart", sheetType: "OBJECT" } }] }],
    );
    const s = await readSpreadsheet(account, ID, (t) => t.name !== "Overview");
    expect(s).toEqual({ spreadsheetId: ID, title: "Tracker", tabs: [{ tabId: 5, name: "It's 2026", rows: [["Title"], ["Bob's", "4"]] }] });
    expect(new URL(urls.at(-1)!).searchParams.getAll("ranges")).toEqual(["'It''s 2026'"]);
  });

  it("says who to share with when it isn't allowed in", async () => {
    answer(() => [403, { error: { status: "PERMISSION_DENIED" } }]);
    await expect(readSpreadsheet(account, ID)).rejects.toThrow(/add robot@example.com as a Viewer/);
    answer(() => [403, { error: { details: [{ reason: "SERVICE_DISABLED" }] } }]);
    await expect(readSpreadsheet(account, ID)).rejects.toThrow(/switched off/);
  });
});
