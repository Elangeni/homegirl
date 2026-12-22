// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/bookshelf
// As the signed-in owner, so row-level security applies.
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { loadBook, loadClubs, loadHolds, loadSeries, loadShelf, loadSubscriptions, loadTerms } from "./data";
import { bookshelfTables, readingLog } from "./export";
import { refreshPayload } from "./enrich";
import { addPick, markPick, reveal, draw } from "./discovery";
import { planImport, type ImportOptions, guessMapping } from "./import/plan";
import { importContext, runImport } from "./import/run";
import { latestRating, stateOf } from "./model";
import type { Details } from "./providers";
import { viewSeries } from "./series";
import { subscriptionStats } from "./subscriptions";
import { acceptSuggestions } from "./suggestions";
import { SYNTHESIS_VERSION, latestSynthesis, loadFeedback, saveFeedback, synthesize, type SynthesisCall } from "./synthesis";
import * as w from "./write";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

const draft = (title: string, extra: Partial<w.BookDraft> = {}): w.BookDraft => ({ title, authors: ["Test Author"], genres: [], subgenres: [], tropes: [], moods: [], links: [], series: [], ...extra });
const value = <T,>(r: w.Result<T>): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(64).fill(1)]);

describe.skipIf(!enabled)("the bookshelf against Postgres", () => {
  let owner: SupabaseClient;
  let other: SupabaseClient;
  let ownerId: string;
  const run = Date.now().toString(36);

  async function signIn(name: string) {
    const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const email = `${name}-${run}@example.com`;
    const password = `test-only-${run}-password`;
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error) throw made.error;
    const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    return { client, id: made.data.user.id };
  }
  const add = async (title: string, extra: Partial<w.BookDraft> = {}, options: Parameters<typeof w.createBook>[3] = {}) =>
    value(await w.createBook(owner, randomUUID(), draft(title, extra), options));
  const book = async (id: string) => (await loadBook(owner, id))!;

  beforeAll(async () => {
    ({ client: owner, id: ownerId } = await signIn("shelf"));
    ({ client: other } = await signIn("shelf-other"));
  });

  it("adds a book from just a title and author, once however often it's sent", async () => {
    const id = randomUUID();
    for (let i = 0; i < 2; i++) value(await w.createBook(owner, id, draft("Plain Book")));
    const b = await book(id);
    expect(b).toMatchObject({ title: "Plain Book", authors: ["Test Author"], isbn: null, pageCount: null, genres: [] });
    expect((await loadShelf(owner)).filter((x) => x.title === "Plain Book")).toHaveLength(1);
    expect(stateOf(b)).toBeNull();
  });

  it("keeps hand edits when details are refreshed, and marks only what the owner changed", async () => {
    const found = draft("Looked Up", { description: "From the source", pageCount: 300, genres: ["Fantasy"], provider: "openlibrary", providerKey: "/works/OL1W" });
    const id = await add("Looked Up", { ...found, pageCount: 312 }, { prefill: value(w.parse(w.BookSchema, found)) });
    expect((await book(id)).manualFields).toEqual(["pageCount"]);
    value(await w.editBook(owner, id, { ...found, pageCount: 312, description: "" }));
    const b = await book(id);
    expect(new Set(b.manualFields)).toEqual(new Set(["pageCount", "description"]));
    expect(b.primaryGenre).toBe("Fantasy");
    const details = { subtitle: "A subtitle", description: "New words", pageCount: 999, isbn: null, published: "2020", genres: ["Horror"], subgenres: [], tropes: [], series: null, link: { label: "Open Library", url: "https://openlibrary.org/works/OL1W" } } as unknown as Details;
    const payload = refreshPayload(b, details);
    expect(payload).toMatchObject({ subtitle: "A subtitle", published: "2020" });
    for (const k of ["description", "page_count", "terms"]) expect(payload).not.toHaveProperty(k);
  });

  it("tags in bulk without losing what's there, and merges a renamed tag", async () => {
    const [a, b] = [await add("Bulk A", { tropes: ["Quest"] }), await add("Bulk B")];
    expect(value(await w.bulkTag(owner, { ids: [a, b], kind: "trope", add: ["Dragons", "dragons"], remove: [] }))).toBe(2);
    expect((await book(a)).tropes).toEqual(["Dragons", "Quest"]);
    value(await w.bulkTag(owner, { ids: [a], kind: "trope", add: [], remove: ["quest"] }));
    expect((await book(a)).tropes).toEqual(["Dragons"]);
    await add("Bulk C", { tropes: ["Dragon"] });
    const terms = await loadTerms(owner);
    value(await w.editTerm(owner, terms.find((t) => t.name === "Dragon")!.id, "Dragons", null));
    const shelf = await loadShelf(owner);
    expect(shelf.find((x) => x.title === "Bulk C")!.tropes).toEqual(["Dragons"]);
    expect((await loadTerms(owner)).filter((t) => t.kind === "trope" && /^dragon/i.test(t.name))).toHaveLength(1);
  });

  it("walks through reading, pausing, finishing and rereading without overwriting history", async () => {
    const id = await add("Reread Me", {}, { tbr: true });
    expect(stateOf(await book(id))).toBe("want");
    value(await w.changeState(owner, id, "reading", "2026-01-02", randomUUID()));
    let b = await book(id);
    expect([stateOf(b), b.tbr, b.readings[0].startedOn]).toEqual(["reading", null, "2026-01-02"]);
    value(await w.changeState(owner, id, "paused", "2026-01-05", randomUUID()));
    value(await w.changeState(owner, id, "reading", "2026-01-09", randomUUID()));
    value(await w.changeState(owner, id, "finished", "2026-01-20", randomUUID()));
    b = await book(id);
    expect(b.readings).toHaveLength(1);
    const first = b.readings[0];
    expect(first).toMatchObject({ status: "finished", startedOn: "2026-01-02", endedOn: "2026-01-20", rating: null });
    value(await w.saveReading(owner, id, first.id, { rating: 4.5, review: "  Loved it.\n\nTwice. ", positive: ["Cozy"] }));

    value(await w.changeState(owner, id, "reading", "2026-06-01", randomUUID()));
    const again = (await book(id)).readings.find((r) => r.status === "reading")!;
    value(await w.saveReading(owner, id, again.id, { status: "finished", endedOn: "2026-06-10", rating: 3 }));
    b = await book(id);
    expect(b.readings).toHaveLength(2);
    expect(b.readings.find((r) => r.id === first.id)).toMatchObject({ rating: 4.5, review: "  Loved it.\n\nTwice. ", positive: ["Cozy"] });
    expect(latestRating(b)).toBe(3);
  });

  it("allows one open reading per book, and a finished one with no start date", async () => {
    const id = await add("One Open");
    value(await w.saveReading(owner, id, randomUUID(), { status: "reading" }));
    expect(await w.saveReading(owner, id, randomUUID(), { status: "paused" })).toMatchObject({ ok: false });
    value(await w.saveReading(owner, id, randomUUID(), { status: "finished", endedOn: "2019" }));
    expect((await book(id)).readings.find((r) => r.status === "finished")).toMatchObject({ startedOn: null, endedOn: "2019", rating: null });
    expect(await w.saveReading(owner, id, randomUUID(), { status: "finished", startedOn: "2025-02-01", endedOn: "2024" })).toMatchObject({ ok: false });
    expect(await w.saveReading(owner, id, randomUUID(), { status: "finished", rating: 4.3 })).toMatchObject({ ok: false });
  });

  it("records a put-down book with several reasons and never invents a rating", async () => {
    const id = await add("Put Down");
    const r = randomUUID();
    value(await w.saveReading(owner, id, r, { status: "dnf", dnfReasons: ["Slow pacing", "Too many elves"], dnfWhere: "Chapter 9", dnfFeeling: "not_in_mood", dnfRevisit: "maybe" }));
    expect((await book(id)).readings[0]).toMatchObject({ rating: null, dnfReasons: ["Slow pacing", "Too many elves"], dnfFeeling: "not_in_mood", dnfRevisit: "maybe", dnfWhere: "Chapter 9" });
    value(await w.saveReading(owner, id, r, { status: "finished" }));
    expect((await book(id)).readings[0]).toMatchObject({ dnfReasons: [], dnfWhere: null, dnfFeeling: null });
  });

  it("orders the to-be-read list, and taking a book off keeps the book", async () => {
    const ids = [await add("T1", {}, { tbr: true }), await add("T2", {}, { tbr: true }), await add("T3", {}, { tbr: true })];
    const order = async () => (await loadShelf(owner)).filter((b) => /^T\d$/.test(b.title) && b.tbr !== null).sort((a, b) => a.tbr! - b.tbr!).map((b) => b.title);
    value(await w.orderTbr(owner, [ids[2], ids[0], ids[1]]));
    expect(await order()).toEqual(["T3", "T1", "T2"]);
    value(await w.setTbr(owner, ids[0], false));
    expect(await order()).toEqual(["T3", "T2"]);
    expect(await book(ids[0])).toBeTruthy();
  });

  it("links books to one series, finds the next unread, and accepts suggestions once", async () => {
    const one = await add("Saga One", { series: [{ name: "The Saga", number: 1 }] });
    await add("Saga Two", { series: [{ name: "the saga", number: 2 }] });
    value(await w.changeState(owner, one, "finished", "2026-02-02", randomUUID()));
    let [series] = (await loadSeries(owner)).filter((s) => s.name === "The Saga");
    expect(series.entries).toHaveLength(2);
    const offered = [{ entryId: null, title: "Saga Three", number: 3, releaseDate: "2999-01-01" }];
    expect(value(await acceptSuggestions(owner, series.id, offered))).toBe(1);
    expect(value(await acceptSuggestions(owner, series.id, offered))).toBe(0);
    [series] = await loadSeries(owner, series.id);
    const view = viewSeries(series, new Map((await loadShelf(owner)).map((b) => [b.id, b])), "2026-12-22");
    expect([view.next?.label, view.finished, view.released, view.status]).toEqual(["Saga Two", 1, 2, "in_progress"]);
    // Adding the listed installment later claims its place instead of doubling it.
    await add("Saga Three", { series: [{ name: "The Saga", number: 3 }] });
    expect((await loadSeries(owner, series.id))[0].entries).toHaveLength(3);
    value(await w.deleteSeries(owner, series.id));
    expect(await book(one)).toBeTruthy();
  });

  it("holds several copies at once; returning a loan keeps the book and its history", async () => {
    const id = await add("Many Ways");
    const loan = randomUUID();
    value(await w.saveRecord(owner, "access", randomUUID(), { book_id: id, kind: "physical", format: "physical" }));
    value(await w.saveRecord(owner, "access", loan, { book_id: id, kind: "library", format: "audiobook", provider: "City Library", borrowed_on: "2026-12-01", due_on: "2026-12-22" }));
    expect(await w.saveRecord(owner, "access", randomUUID(), { book_id: id, kind: "library", borrowed_on: "2026-12-10", due_on: "2026-12-01" })).toMatchObject({ ok: false });
    value(await w.renewLoan(owner, loan, "2027-01-12"));
    value(await w.renewLoan(owner, loan, "2027-01-12"));
    value(await w.saveReading(owner, id, randomUUID(), { status: "finished", format: "audiobook", source: "library" }));
    value(await w.returnLoan(owner, loan, "2026-12-20"));
    const b = await book(id);
    expect(b.access).toHaveLength(2);
    expect(b.access.find((a) => a.id === loan)).toMatchObject({ dueOn: "2027-01-12", renewals: 1, returnedOn: "2026-12-20" });
    expect(b.readings).toHaveLength(1);
  });

  it("turns a claimed hold into one loan", async () => {
    const id = await add("Held");
    const hold = randomUUID();
    value(await w.saveRecord(owner, "hold", hold, { book_id: id, library: "City Library", format: "ebook", status: "ready", claim_by: "2026-12-25" }));
    value(await w.claimHold(owner, hold, "2026-12-22", "2027-01-05"));
    await w.claimHold(owner, hold, "2026-12-22", "2027-01-05");
    expect((await loadHolds(owner)).find((h) => h.id === hold)?.status).toBe("claimed");
    expect((await book(id)).access).toEqual([expect.objectContaining({ kind: "library", provider: "City Library", format: "ebook", dueOn: "2027-01-05" })]);
  });

  it("adds up a subscription across a promotion and counts its books", async () => {
    const sub = randomUUID();
    value(await w.saveRecord(owner, "subscription", sub, { name: "Test Unlimited", started_on: "2026-01-15", billing_months: 1, currency: "usd" }));
    value(await w.saveRecord(owner, "price", randomUUID(), { subscription_id: sub, starts_on: "2026-01-15", amount: 0.99, covers_months: 3, promotional: true }));
    value(await w.saveRecord(owner, "price", randomUUID(), { subscription_id: sub, starts_on: "2026-04-15", amount: 11.99 }));
    const id = await add("Subscribed");
    value(await w.saveReading(owner, id, randomUUID(), { status: "finished", source: "kindle_unlimited", subscriptionId: sub }));
    const stats = subscriptionStats((await loadSubscriptions(owner)).find((s) => s.id === sub)!, await loadShelf(owner), "2026-06-01");
    expect([stats.spent, stats.finished, stats.costPerFinished, stats.renewsOn]).toEqual([24.97, 1, 24.97, "2026-06-15"]);
    value(await w.deleteRecord(owner, "subscription", sub));
    expect((await book(id)).readings[0].subscriptionId).toBeNull();
  });

  it("ties club selections to existing books, with one current pick", async () => {
    const club = randomUUID();
    value(await w.saveRecord(owner, "club", club, { name: "Tuesday Club" }));
    const [a, b] = [await add("Club A"), await add("Club B")];
    const [sa, sb] = [randomUUID(), randomUUID()];
    value(await w.saveRecord(owner, "selection", sa, { club_id: club, book_id: a }));
    value(await w.saveRecord(owner, "selection", sb, { club_id: club, book_id: b }));
    expect(await w.saveRecord(owner, "selection", randomUUID(), { club_id: club, book_id: a })).toMatchObject({ ok: false });
    value(await w.setCurrentSelection(owner, sa));
    value(await w.setCurrentSelection(owner, sb));
    value(await w.saveRecord(owner, "meeting", randomUUID(), { club_id: club, selection_id: sb, meets_on: "2027-01-10", meets_at: "19:30", link: "" }));
    expect(await w.saveRecord(owner, "meeting", randomUUID(), { club_id: club, meets_on: "2027-01-10", link: "javascript:alert(1)" })).toMatchObject({ ok: false });
    value(await w.saveRecord(owner, "clubNote", randomUUID(), { club_id: club, selection_id: sb, kind: "question", body: "Why the lighthouse?" }));
    const [c] = await loadClubs(owner, club);
    expect(c.selections.map((s) => [s.bookId, s.state])).toEqual(expect.arrayContaining([[a, "past"], [b, "current"]]));
    expect([c.meetings[0].meetsAt, c.notes[0].kind]).toEqual(["19:30", "question"]);
    expect((await book(b)).clubs[0]).toMatchObject({ clubName: "Tuesday Club", state: "current" });
  });

  it("imports a spreadsheet, exactly preserving words, and running it again changes nothing", async () => {
    const header = ["Title", "Author", "Status", "Rating", "Date Finished", "Genre", "Review", "Shelf code"];
    const review = 'Line one\n\n  "quoted", indented — ok ';
    const cells = [
      ["Import One", "Ann Writer", "Read", "4.5", "3/9/2024", "Fantasy, Romance", review, "X1"],
      ["Import One", "Ann Writer", "Read", "3", "2025", "Fantasy", "Second time", "X2"],
      ["Import Two", "Bo Writer", "DNF", "", "", "", "", ""],
      ["Import Three", "Cy Writer", "TBR", "", "", "", "", ""],
      ["", "No Title", "Read", "", "", "", "", ""],
      ["Plain Book", "Test Author", "Read", "5", "2023", "Mystery", "", ""],
    ];
    const options: ImportOptions = { mapping: guessMapping(header), ratingScale: 5, dateOrder: "mdy", defaultStatus: "shelf", statusWords: {}, keepRepeats: false };
    const go = async () => {
      const context = await importContext(owner);
      const { rows } = planImport(header, cells.map((c, i) => ({ row: i + 2, cells: c })), options, context.existing, new Set(context.importedKeys));
      const batch = rows.map(({ row, action, notes, raw, book, reading, tbr, importKey }) => ({ row, action, notes, raw, book, reading, tbr, importKey }));
      return value(await runImport(owner, { importId: randomUUID(), fileName: "tracker.csv", mapping: {}, rows: batch })).map((o) => o.outcome);
    };
    expect(await go()).toEqual(["imported", "imported", "imported", "imported", "failed", "imported"]);
    const before = await loadShelf(owner, { words: true });
    const one = before.filter((b) => b.title === "Import One");
    expect(one).toHaveLength(1);
    expect(one[0].readings.map((r) => [r.rating, r.endedOn, r.review]).sort()).toEqual([[3, "2025", "Second time"], [4.5, "2024-03-09", review]]);
    expect(before.find((b) => b.title === "Import Two")!.readings[0]).toMatchObject({ status: "dnf", rating: null });
    expect(before.find((b) => b.title === "Import Three")!.tbr).not.toBeNull();
    expect(before.filter((b) => b.title === "Plain Book")).toHaveLength(1);
    expect(await go()).toEqual(["skipped", "skipped", "skipped", "skipped", "failed", "skipped"]);
    const strip = (books: typeof before) => books.map((b) => [b.id, b.readings.length, b.genres]);
    expect(strip(await loadShelf(owner))).toEqual(strip(before));
    const { data } = await owner.from("book_import_rows").select("raw, outcome").eq("row_number", 6).limit(1);
    expect(data?.[0]).toMatchObject({ outcome: "failed", raw: { Author: "No Title" } });
  });

  it("exports every relationship, and a reading log with a row per reading", async () => {
    const tables = await bookshelfTables(owner);
    const ids = new Set(tables.books.map((b) => b.id));
    expect(tables.readings.length).toBeGreaterThan(5);
    for (const t of ["readings", "book_term_links", "book_access", "club_selections"]) for (const r of tables[t]) expect(ids.has(r.book_id)).toBe(true);
    const shelf = await loadShelf(owner, { words: true });
    expect(readingLog(shelf).match(/Reread Me/g)).toHaveLength(2);
  });

  it("deals covers without their titles, and remembers what was dismissed or added", async () => {
    const [a, b] = [await add("Secret Title"), await add("Other Secret")];
    for (const id of [a, b]) value(await w.setCover(owner, ownerId, "book", id, PNG.buffer));
    const first = value(await draw(owner, { mode: "shelf" }));
    expect(first.covers.map((c) => c.key).sort()).toEqual([`book:${a}`, `book:${b}`].sort());
    expect(JSON.stringify(first)).not.toContain("Secret");
    value(await markPick(owner, `book:${a}`, "dismissed"));
    expect(value(await draw(owner, { mode: "shelf" })).covers.map((c) => c.key)).toEqual([`book:${b}`]);
    expect(value(await draw(owner, { mode: "shelf", again: true })).covers).toHaveLength(2);
    expect(value(await reveal(owner, `book:${b}`))).toMatchObject({ title: "Other Secret", onTbr: false });
    expect(value(await addPick(owner, ownerId, `book:${b}`))).toBe(b);
    expect((await book(b)).tbr).not.toBeNull();
  });

  it("asks Claude only when asked, reuses the answer, and respects the cap and corrections", async () => {
    let calls = 0;
    const shelf = async () => loadShelf(owner, { words: true });
    const call: SynthesisCall = async (digest) => {
      calls++;
      const ref = /\[(B\d+)\] Reread Me/.exec(digest)![1];
      return { raw: { patterns: [{ theme: "pacing", statement: "You like a second visit.", strength: "strong", evidence: [{ book: ref, quote: "Loved it." }, { book: "B999", quote: null }] }] }, inputTokens: 1000, outputTokens: 100, problem: null };
    };
    expect(await synthesize(owner, await shelf(), { call: null, capUsd: 2 })).toMatchObject({ ok: false });
    expect(await synthesize(owner, await shelf(), { call, capUsd: 0 })).toMatchObject({ ok: false });
    expect(calls).toBe(0);
    expect(value(await synthesize(owner, await shelf(), { call, capUsd: 2 }))).toEqual({ reused: false });
    expect(value(await synthesize(owner, await shelf(), { call, capUsd: 2 }))).toEqual({ reused: true });
    expect(calls).toBe(1);
    const [claim] = (await latestSynthesis(owner, []))!.claims;
    expect(claim).toMatchObject({ strength: "tentative", evidence: [{ title: "Reread Me", quote: "Loved it." }] });
    value(await saveFeedback(owner, { claimKey: claim.key, claim: claim.statement, verdict: "dismissed" }));
    expect((await latestSynthesis(owner, await loadFeedback(owner)))!.claims).toEqual([]);
    expect(SYNTHESIS_VERSION).toBeGreaterThan(0);
  });

  it("shows another account nothing and lets it change nothing", async () => {
    const id = await add("Private Book");
    value(await w.setCover(owner, ownerId, "book", id, PNG.buffer));
    const path = (await owner.from("books").select("cover_path").eq("id", id).single()).data!.cover_path;
    for (const [name, rows] of Object.entries(await bookshelfTables(other))) expect([name, rows.length]).toEqual([name, 0]);
    expect(await loadBook(other, id)).toBeNull();
    expect((await other.storage.from("book-covers").download(path)).error).not.toBeNull();
    expect((await other.storage.from("book-covers").upload(`${ownerId}/books/${id}/x.png`, PNG, { contentType: "image/png" })).error).not.toBeNull();
    expect(await w.saveReading(other, id, randomUUID(), { status: "finished" })).toMatchObject({ ok: false });
    expect(await w.saveRecord(other, "quote", randomUUID(), { book_id: id, body: "mine" })).toMatchObject({ ok: false });
    expect(await w.setTbr(other, id, true)).toMatchObject({ ok: false });
    expect(value(await w.deleteBooks(other, [id]))).toBe(0);
    expect((await book(id)).readings).toHaveLength(0);
    const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    expect((await anon.from("books").select("id")).data ?? []).toEqual([]);
  });

  it("deletes a book with everything that belongs to it, cover included", async () => {
    const id = await add("Goodbye");
    value(await w.setCover(owner, ownerId, "book", id, PNG.buffer));
    expect(await w.setCover(owner, ownerId, "book", id, new TextEncoder().encode("<svg onload=alert(1)>").buffer as ArrayBuffer)).toMatchObject({ ok: false });
    value(await w.saveReading(owner, id, randomUUID(), { status: "finished" }));
    expect(value(await w.deleteBooks(owner, [id]))).toBe(1);
    expect((await owner.from("readings").select("id").eq("book_id", id)).data).toEqual([]);
    expect((await owner.storage.from("book-covers").list(`${ownerId}/books/${id}`)).data).toEqual([]);
  });
});
