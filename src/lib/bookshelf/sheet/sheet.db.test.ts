// Runs against a local Supabase stack, never production; see ../bookshelf.db.test.ts.
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ownerJobClient } from "../../supabase/admin";
import { loadShelf } from "../data";
import * as w from "../write";
import { SheetError, type Tab } from "./google";
import type { SheetSettings } from "./merge";
import { loadSheetSync, saveSheetSync, stopSheetSync, syncSheet } from "./sync";

vi.mock("server-only", () => ({}));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);
const value = <T,>(r: w.Result<T>): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const HEADER = ["", "Title", "Author", "Genre", "Status", "Rating", "Date Finished", "Thoughts"];
const settings: SheetSettings = {
  headerRow: 1, columns: { Title: "title", Author: "author", Genre: "genre", Status: "status", Rating: "rating", "Date Finished": "finished", Thoughts: "review" },
  ratingScale: 5, dateOrder: "mdy", defaultStatus: "finished", statusWords: {}, keepRepeats: false,
};
const ID = "s".repeat(44);

describe.skipIf(!enabled)("the sheet sync against Postgres", () => {
  let owner: SupabaseClient;
  let admin: SupabaseClient;
  let ownerId: string;
  let sheet: Record<string, string[][]>;

  beforeAll(async () => {
    admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const made = await admin.auth.admin.createUser({ email: `sheet-${randomUUID()}@example.com`, email_confirm: true });
    if (made.error) throw made.error;
    ownerId = made.data.user.id;
    // The way the daily run signs in.
    ({ supabase: owner } = await ownerJobClient(admin, ownerId));
  });

  const line = (title: string, status: string, rating = "", finished = "", thoughts = "", genre = "Fantasy") => ["", title, "Ann Writer", genre, status, rating, finished, thoughts];
  const go = async (budgetMs = 60_000) =>
    value(await syncSheet(owner, ownerId, {
      budgetMs,
      read: async (spreadsheetId, wanted) => ({ spreadsheetId, title: "Tracker", tabs: Object.entries(sheet).map(([name, rows]): Tab => ({ tabId: Number(name), name, rows: [HEADER, ...rows] })).filter(wanted) }),
    }))!.report;
  const get = async (title: string) => (await loadShelf(owner, { words: true })).filter((b) => b.title === title);

  it("runs only once a sheet is chosen, as the owner and nobody else", async () => {
    expect(value(await syncSheet(owner, ownerId, { budgetMs: 1000 }))).toBeNull();
    value(await saveSheetSync(owner, ownerId, { spreadsheetId: ID, title: "Tracker", tabId: 2026, tabName: "2026", settings }));
    const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    expect((await anon.from("book_sheets").select("*")).data ?? []).toEqual([]);
    // What the daily route checks before signing in.
    expect((await admin.from("book_sheets").select("owner_id").eq("owner_id", ownerId).maybeSingle()).data).toEqual({ owner_id: ownerId });
  });

  it("brings rows over, joins what's already here, and does nothing the second time", async () => {
    const had = value(await w.createBook(owner, randomUUID(), { title: "Already Here", authors: ["Ann Writer"], genres: [], subgenres: [], tropes: [], moods: [], links: [], series: [] }));
    value(await w.saveReading(owner, had, randomUUID(), { status: "reading" }));
    sheet = { 2026: [line("One", "Read", "4.5 ★", "2026-10-15", "Good.\n\nVery."), line("Two", "DNF", "1 ★"), line("Three", "Reading"), line("Four", "TBR"), line("Already Here", "Read", "3 ★", "2026-11-01"), line("Odd", "Sort of")] };
    expect(await go()).toMatchObject({ added: 4, updated: 1, attention: [{ title: "Odd", row: 7 }] });
    expect((await get("One"))[0].readings).toMatchObject([{ status: "finished", rating: 4.5, endedOn: "2026-10-15", review: "Good.\n\nVery." }]);
    expect((await get("Two"))[0].readings).toMatchObject([{ status: "dnf", rating: 1, endedOn: "2026" }]);
    expect((await get("Four"))[0].tbr).not.toBeNull();
    expect((await get("Already Here"))[0].readings).toMatchObject([{ status: "finished", rating: 3, endedOn: "2026-11-01" }]);
    const before = await loadShelf(owner, { words: true });
    expect(await go()).toMatchObject({ added: 0, updated: 0, unchanged: 5, gone: 0 });
    expect(await loadShelf(owner, { words: true })).toEqual(before);
  });

  it("updates the same reading, moves with rows, and picks up a new year", async () => {
    sheet = { 2026: [line("Two", "DNF", "1.5 ★", "", "Not for me"), line("One", "Read", "5 ★", "2026-10-15", "Good.\n\nVery.")], 2027: [line("Three", "Read", "4 ★", "2027-01-03"), line("Four", "Reading"), line("One", "Read", "4 ★", "2027-02-02")] };
    expect(await go()).toMatchObject({ added: 2, updated: 3, gone: 1, attention: [] });
    expect((await get("Two"))[0].readings).toMatchObject([{ rating: 1.5, review: "Not for me" }]);
    expect((await get("Three"))[0].readings).toMatchObject([{ status: "finished", rating: 4, endedOn: "2027-01-03" }]);
    const four = (await get("Four"))[0];
    expect(four.tbr).toBeNull();
    expect(four.readings).toMatchObject([{ status: "reading" }]);
    expect((await get("One"))[0].readings.map((r) => r.rating).sort()).toEqual([4, 5]);
    // No longer in the sheet, still on the shelf.
    expect(await get("Already Here")).toHaveLength(1);
  });

  it("keeps what the owner changed or removed here", async () => {
    const [two, three] = [(await get("Two"))[0], (await get("Three"))[0]];
    value(await w.saveReading(owner, two.id, two.readings[0].id, { rating: 3 }));
    value(await w.deleteReading(owner, three.readings[0].id));
    value(await w.deleteBooks(owner, [(await get("Four"))[0].id]));
    sheet[2026][0] = line("Two", "DNF", "2 ★", "", "Changed my mind");
    const report = await go();
    expect(report.kept.map((k) => k.title).sort()).toEqual(["Four", "Three", "Two"]);
    expect((await get("Two"))[0].readings).toMatchObject([{ rating: 3, review: "Changed my mind" }]);
    expect((await get("Three"))[0].readings).toEqual([]);
    expect(await get("Four")).toEqual([]);
    expect(await go()).toMatchObject({ added: 0, updated: 0 });
  });

  it("carries on after running out of time, and reports a failure without touching books", async () => {
    sheet[2027].push(line("Late", "Read"));
    expect((await go(-1)).remaining).toBeGreaterThan(0);
    expect((await loadSheetSync(owner))!.lastStatus).toBe("partial");
    expect(await go()).toMatchObject({ added: 1, remaining: 0 });
    const before = await loadShelf(owner, { words: true });
    const failed = await syncSheet(owner, ownerId, { budgetMs: 1000, read: async () => { throw new SheetError("Not shared."); } });
    expect(failed).toEqual({ ok: false, error: "Not shared." });
    expect(await loadSheetSync(owner)).toMatchObject({ lastStatus: "failed", lastReport: { error: "Not shared." } });
    expect(await loadShelf(owner, { words: true })).toEqual(before);
  });

  it("won't run twice at once, and remembers its rows after being stopped", async () => {
    await owner.from("book_sheets").update({ running_since: new Date().toISOString() }).eq("owner_id", ownerId);
    expect(await syncSheet(owner, ownerId, { budgetMs: 1000 })).toMatchObject({ ok: false, error: expect.stringContaining("already syncing") });
    value(await stopSheetSync(owner, ownerId));
    value(await saveSheetSync(owner, ownerId, { spreadsheetId: ID, title: "Tracker", tabId: 2026, tabName: "2026", settings }));
    expect(await go()).toMatchObject({ added: 0, updated: 0 });
  });
});
