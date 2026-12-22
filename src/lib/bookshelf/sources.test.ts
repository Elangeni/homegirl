import { describe, expect, it, vi } from "vitest";
import { zipFiles } from "../export/zip";
import { columnNames, guessDateOrder, guessHeaderRow, guessMapping, planImport, readAuthors, readDate, readFormat, readRating, readSource, readStatus, type Existing, type ImportOptions } from "./import/plan";
import { fillBlanks } from "./import/run";
import { readXlsx, serialToDate } from "./import/xlsx";
import { matchKey } from "./model";
import { ProviderError, bookDetails, catalogDate, fetchCover, fetchJson, parseSeries, searchBooks, toInstallments, toMatch, unmark, type Match } from "./providers";
import { genresFrom } from "./subjects";

const HEAD = ["Book Title", "Author", "Status", "Rating", "Date Started", "Date Finished", "Genre", "Sub-Genre", "Thoughts", "Series", "Notes", "Notes"];
const options = (o: Partial<ImportOptions> = {}): ImportOptions => ({ mapping: guessMapping(HEAD), ratingScale: 5, dateOrder: "mdy", defaultStatus: "shelf", statusWords: {}, keepRepeats: false, ...o });
const plan = (rows: string[][], o: Partial<ImportOptions> = {}, existing: Existing[] = [], done = new Set<string>()) => planImport(HEAD, rows.map((cells, i) => ({ row: i + 2, cells })), options(o), existing, done);

describe("reading a spreadsheet's cells", () => {
  it("finds the header under a title row and guesses each column once", () => {
    expect(guessHeaderRow([["My books"], [], HEAD, ["Emma"]])).toBe(2);
    expect(guessMapping(HEAD)).toEqual(["title", "author", "status", "rating", "started", "finished", "genre", "subgenre", "review", "series", "notes", "ignore"]);
    expect(columnNames(["Notes", "", "Notes"], 4)).toEqual(["Notes", "Column 2", "Notes (column 3)", "Column 4"]);
  });
  it.each([["Read", "finished"], ["DNF", "dnf"], ["DNF'd at 40%", "dnf"], ["Did not finish", "dnf"], ["Currently Reading", "reading"], ["To-Be-Read", "want"], ["on hold", "paused"], ["Shelved forever", null]])("reads the status %s", (word, status) => expect(readStatus(word)).toBe(status));
  it.each([["3/4/2024", "2024-03-04"], ["2024-03-04 00:00:00", "2024-03-04"], ["March 4th, 2024", "2024-03-04"], ["4 Mar 2024", "2024-03-04"], ["Mar 2024", "2024-03"], ["2024", "2024"], ["3/2024", "2024-03"], ["13/40/2024", null], ["last summer", null]])("reads the date %s", (text, date) => expect(readDate(text, "mdy")).toBe(date));
  it("goes by the date order that reads more, not one stray value", () => {
    expect(guessDateOrder(["3/19/2024", "13/40/2024", "3/1/2024"])).toBe("mdy");
    expect(guessDateOrder(["19/3/2024", "1/3/2024"])).toBe("dmy");
    expect(guessDateOrder([])).toBe("mdy");
  });
  it("reads ratings many ways; blank and zero mean unrated", () => {
    const r = (v: string, scale: 5 | 10 | 100 = 5) => readRating(v, scale)?.rating;
    expect([r("4.5"), r("★★★½"), r("4 stars"), r("7", 10), r("8/10"), r("90", 100), r("4,5")]).toEqual([4.5, 3.5, 4, 3.5, 4, 4.5, 4.5]);
    expect([r(""), r("0"), r("N/A")]).toEqual([null, null, null]);
    expect(readRating("7", 5)).toBeNull();
    expect(readRating("great", 5)).toBeNull();
    expect(readRating("4.25", 5)).toEqual({ rating: 4.5, note: "Rating 4.25 rounded to 4.5." });
  });
  it("tells one author from two, and formats from sources", () => {
    expect(readAuthors("Le Guin, Ursula K.")).toEqual(["Ursula K. Le Guin"]);
    expect(readAuthors("Tolkien, J. R. R.")).toEqual(["J. R. R. Tolkien"]);
    expect(readAuthors("Neil Gaiman, Terry Pratchett")).toEqual(["Neil Gaiman", "Terry Pratchett"]);
    expect(readAuthors("Neil Gaiman & Terry Pratchett")).toEqual(["Neil Gaiman", "Terry Pratchett"]);
    expect([readFormat("Audible"), readFormat("Kindle"), readFormat("Paperback"), readFormat("?")]).toEqual(["audiobook", "ebook", "physical", null]);
    expect([readSource("Libby"), readSource("KU"), readSource("a friend"), readSource("own"), readSource("?")]).toEqual(["library", "kindle_unlimited", "borrowed", "physical", null]);
  });
});

describe("planning an import", () => {
  it("keeps review text exactly and every original cell, ignored columns included", () => {
    const text = "Loved it.\n\n  Two spaces kept. ";
    const [row] = plan([["Emma", "Jane Austen", "Read", "4.5", "3/1/2024", "3/19/2024", "Classics, Romance", "Regency", text, "", "mine", "second"]]).rows;
    expect(row).toMatchObject({ action: "new", status: "finished", rating: 4.5, ended: "2024-03-19" });
    expect(row.reading).toMatchObject({ review: text, notes: "mine", startedOn: "2024-03-01" });
    expect(row.book).toMatchObject({ genres: ["Classics", "Romance"], primaryGenre: "Classics", subgenres: ["Regency"] });
    expect(row.raw).toMatchObject({ Thoughts: text, "Notes (column 12)": "second" });
  });
  it("stops at what it can't place instead of dropping it", () => {
    const { rows, unknownStatuses } = plan([["", "Someone", "Read"], ["Beloved", "Toni Morrison", "Shelved forever"], ["Circe", "", "TBR", "4"]]);
    expect(rows.map((r) => r.action)).toEqual(["error", "error", "error"]);
    expect(unknownStatuses).toEqual(["Shelved forever"]);
    expect(plan([["Beloved", "Toni Morrison", "Shelved forever"]], { statusWords: { "shelved forever": "dnf" } }).rows[0]).toMatchObject({ action: "new", status: "dnf", rating: null });
  });
  it("leaves bad values blank and says so", () => {
    const [row] = plan([["Emma", "", "Read", "11", "5/2/2024", "5/1/2024"]]).rows;
    expect(row).toMatchObject({ action: "new", rating: null });
    expect(row.reading).toMatchObject({ startedOn: null, endedOn: "2024-05-01" });
    expect(row.notes).toHaveLength(2);
  });
  it("skips repeats unless they're meant, and rows imported before", () => {
    const row = ["Kindred", "Octavia E. Butler", "Read", "5", "", "2023"];
    const first = plan([row, row]);
    expect(first.rows.map((r) => r.action)).toEqual(["new", "skip"]);
    expect(plan([row, row], { keepRepeats: true }).rows.map((r) => r.action)).toEqual(["new", "new"]);
    expect(plan([row], {}, [], new Set([first.rows[0].importKey])).rows[0].action).toBe("skip");
  });
  it("adds to a book that's already there, and doesn't repeat a reading it has", () => {
    const existing: Existing[] = [{ id: "b", matchKey: matchKey("Emma", "Jane Austen"), isbn: null, provider: null, providerKey: null, tbr: false, readings: [{ status: "finished", startedOn: null, endedOn: "2024-03-19" }] }];
    expect(plan([["Emma", "Jane Austen", "Read", "", "", "3/19/2024"], ["Emma", "Jane Austen", "Read", "", "", "2019"], ["Emma", "Jane Austen", "TBR"]], {}, existing).rows.map((r) => r.action)).toEqual(["skip", "add", "skip"]);
  });
  it("splits a series number from its name", () => {
    expect(plan([["The Hobbit", "", "TBR", "", "", "", "", "", "", "Middle-earth #0.5"]]).rows[0].book!.series).toEqual([{ name: "Middle-earth", number: 0.5, kind: "main" }]);
  });
  it("fills only blanks on a book already on the shelf", () => {
    expect(fillBlanks({ subtitle: "Mine", genres: ["Horror"], pageCount: null }, { subtitle: "Theirs", genres: ["Fantasy"], pageCount: 200 } as never)).toEqual({ pageCount: 200 });
  });
});

describe("workbooks", () => {
  const file = (sheet: string, extra: Record<string, string> = {}) =>
    zipFiles(Object.entries({
      "xl/workbook.xml": `<workbook><sheets><sheet name="Books &amp; more" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst><si><t>Title</t></si><si><r><t>Two </t></r><r><t xml:space="preserve">parts &lt;3</t></r></si></sst>`,
      "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="m/d/yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheet}</sheetData></worksheet>`, ...extra,
    }).map(([name, text]) => ({ name, data: new TextEncoder().encode(text) })));
  it("reads shared text, dates, numbers and gaps", () => {
    const [s] = readXlsx(file(`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="3"><c r="A3" s="1"><v>45370</v></c><c r="B3"><v>4.500000000000001</v></c><c r="C3" t="inlineStr"><is><t>a\r\nb</t></is></c><c r="D3" t="b"><v>1</v></c></row>`));
    expect(s.name).toBe("Books & more");
    expect(s.rows).toEqual([["Title", "", "Two parts <3"], [], ["2024-03-19", "4.5", "a\nb", "TRUE"]]);
  });
  it("knows both date systems and refuses something that isn't a workbook", () => {
    expect(serialToDate(1)).toBe("1900-01-01");
    expect(serialToDate(43908, true)).toBe(serialToDate(45370));
    expect(serialToDate(-1)).toBeNull();
    expect(() => readXlsx(new TextEncoder().encode("Title,Author\n"))).toThrow(/readable/);
  });
});

describe("book lookups", () => {
  /** A cache table that's always empty. */
  const noCache = () => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "lt", "delete", "upsert"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: null });
    chain.then = (done: (v: unknown) => void) => done({ count: 0, data: null, error: null });
    return { from: () => chain } as never;
  };
  const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("turns results into matches, without repeats or nameless ones", async () => {
    const docs = [{ key: "/works/OL1W", title: "Emma", author_name: ["Jane Austen", "Jane Austen"], first_publish_year: 1815, cover_i: 5, number_of_pages_median: 300 }, { key: "/works/OL2W" }];
    const got = await searchBooks(noCache(), "emma austen", answer({ docs }));
    expect(got).toEqual([expect.objectContaining({ title: "Emma", authors: ["Jane Austen"], published: "1815", cover: "https://covers.openlibrary.org/b/id/5-M.jpg" })]);
    expect(toMatch({ key: "k", title: "No extras" })).toMatchObject({ authors: [], published: null, pageCount: null, cover: null });
  });
  it("prefills only what the source said, tidied", async () => {
    const match: Match = { provider: "openlibrary", key: "/works/OL1W", title: "Emma", subtitle: null, authors: ["Jane Austen"], published: "1815", pageCount: 300, cover: null };
    const d = await bookDetails(noCache(), match, answer({ description: { value: "**A *comedy*** of errors\r\n----------\nAlso contained in" }, subjects: ["Fiction, romance, historical", "award:something"] }));
    expect(d.description).toBe("A comedy of errors");
    expect(d.genres).toContain("Romance");
    expect(d).toMatchObject({ title: "Emma", isbn: null, series: null });
  });
  it("explains an outage plainly instead of failing", async () => {
    await expect(fetchJson("https://a.test/x", vi.fn(async () => { throw new TypeError("offline"); }) as unknown as typeof fetch)).rejects.toThrow(ProviderError);
    await expect(fetchJson("https://a.test/x", answer({}, 429))).rejects.toThrow(/slow down/);
    await expect(fetchJson("https://a.test/x", answer({}, 503))).rejects.toThrow(/enter the details yourself/);
    expect(await fetchJson("https://a.test/x", answer({}, 404))).toBeNull();
  });
  it("won't fetch a cover from an address that isn't a known cover host", async () => {
    const f = answer({});
    for (const url of ["http://127.0.0.1/x.png", "https://covers.openlibrary.org.evil.test/b/id/1-L.jpg", "file:///etc/passwd", "nonsense"]) expect(await fetchCover(url, f)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("reads catalog dates, series and markdown", () => {
    expect(["March 4, 2020", "Mar 2020", "4 March 2020", "c1998", "[n.d.]", null].map(catalogDate)).toEqual(["2020-03-04", "2020-03", "2020-03-04", "1998", null, null]);
    expect(parseSeries("The Broken Earth, #1")).toEqual({ name: "The Broken Earth", number: 1 });
    expect(parseSeries("Discworld")).toEqual({ name: "Discworld", number: null });
    expect(unmark("[A link](https://x.test) and 2 * 3 * 4")).toBe("A link and 2 * 3 * 4");
    expect(genresFrom(["FICTION / Fantasy / Epic", "Fantasy fiction", "Dragons", "Large type books"])).toMatchObject({ genres: ["Fantasy"], tropes: ["Dragons"] });
  });
  it("lists installments by order, with the earliest release and only as exact as stated", () => {
    const row = (b: string, bLabel: string, ord?: string, date?: string, precision?: string) => Object.fromEntries(Object.entries({ b, bLabel, ord, date, precision }).filter(([, v]) => v).map(([k, value]) => [k, { value }]));
    expect(toInstallments([row("http://w/2", "Two", "2", "2016-01-01T00:00:00Z", "9"), row("http://w/1", "One", "1", "2015-08-04T00:00:00Z", "11"), row("http://w/1", "One", "1", "2017-01-01T00:00:00Z", "11"), row("http://w/3", "Q123", "3")])).toEqual([
      { title: "One", number: 1, releaseDate: "2015-08-04", url: "https://w/1" },
      { title: "Two", number: 2, releaseDate: "2016", url: "https://w/2" },
    ]);
  });
});
