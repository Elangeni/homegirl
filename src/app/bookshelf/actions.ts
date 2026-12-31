"use server";

// Every action checks the session (asOwner), validates its input in src/lib/bookshelf, and
// answers with { ok, value } or { ok: false, error } to show beside the control that sent it.
import { refresh } from "next/cache";
import { parseCsv } from "@/lib/seed/csv";
import * as discovery from "@/lib/bookshelf/discovery";
import { loadShelf, loadSubscriptions, loadTerms } from "@/lib/bookshelf/data";
import { refreshBook as refreshFromSource } from "@/lib/bookshelf/enrich";
import { importContext, runImport, type ImportBatch, type RowOutcome } from "@/lib/bookshelf/import/run";
import type { Existing } from "@/lib/bookshelf/import/plan";
import { readXlsx, type Sheet } from "@/lib/bookshelf/import/xlsx";
import type { BookState } from "@/lib/bookshelf/model";
import { MatchSchema, bookDetails, fetchCover, searchBooks, searchSeries, seriesInstallments, type Details, type Match, type SeriesCandidate } from "@/lib/bookshelf/providers";
import { asOwner } from "@/lib/bookshelf/server";
import { SheetError, accountFromEnv, parseSheetLink, readSpreadsheet } from "@/lib/bookshelf/sheet/google";
import { saveSheetSync, stopSheetSync, syncSheet, type SheetChoice, type SyncReport } from "@/lib/bookshelf/sheet/sync";
import { SHELF_PREFS_KEY, SORTS, type ShelfPrefs } from "@/lib/bookshelf/browse";
import { acceptSuggestions, seriesSuggestions, type Suggestion } from "@/lib/bookshelf/suggestions";
import { removeFeedback, saveFeedback, synthesisCap, synthesisFromEnv, synthesize } from "@/lib/bookshelf/synthesis";
import * as write from "@/lib/bookshelf/write";
import { bad, ok, type RecordKind, type Result } from "@/lib/bookshelf/write";
import { setPreference } from "@/lib/preferences";

/** Runs a change, then has the page show it. */
async function change<T>(work: Parameters<typeof asOwner<T>>[0]): Promise<Result<T>> {
  const result = await asOwner(work);
  if (result.ok) refresh();
  return result;
}

// --- Finding and adding books ------------------------------------------------

export async function lookUpBooks(query: string): Promise<Result<Match[]>> {
  return asOwner(async (s) => ok(await searchBooks(s, String(query))));
}

export async function lookUpDetails(match: Match): Promise<Result<Details>> {
  return asOwner(async (s) => {
    const m = write.parse(MatchSchema, match);
    return m.ok ? ok(await bookDetails(s, m.value)) : m;
  });
}

export async function addBook(input: {
  id: string;
  draft: write.BookDraft;
  /** The details the form started with, so only the owner's own changes are protected as theirs. */
  prefill: write.BookDraft | null;
  coverFrom: string | null;
  tbr: boolean;
  reading: { id: string; draft: write.ReadingDraft } | null;
}): Promise<Result<string>> {
  return change(async (s, ownerId) => {
    const prefill = input.prefill ? discovery.parsedPrefill(input.prefill) : null;
    const made = await write.createBook(s, input.id, input.draft, { prefill, tbr: Boolean(input.tbr) });
    if (!made.ok) return made;
    if (input.reading) {
      const read = await write.saveReading(s, made.value, input.reading.id, input.reading.draft);
      if (!read.ok) return read;
    }
    if (input.coverFrom) {
      // A missing cover never blocks the book.
      const bytes = await fetchCover(String(input.coverFrom));
      if (bytes) await write.setCover(s, ownerId, "book", made.value, bytes, { manual: false }).catch(() => null);
    }
    return made;
  });
}

export async function editBook(id: string, draft: write.BookDraft) {
  return change((s) => write.editBook(s, id, draft));
}
export async function deleteBooks(ids: string[]) {
  return change((s) => write.deleteBooks(s, ids));
}
export async function bulkTag(input: unknown) {
  return change((s) => write.bulkTag(s, input));
}
export async function refreshDetails(id: string, chosen?: Match) {
  return change(async (s, ownerId) => {
    const m = chosen ? write.parse(MatchSchema, chosen) : null;
    if (m && !m.ok) return m;
    return refreshFromSource(s, ownerId, id, m?.value);
  });
}

export async function uploadCover(kind: "book" | "series", id: string, form: FormData): Promise<Result> {
  return change(async (s, ownerId) => {
    const file = form.get("cover");
    if (!(file instanceof File) || !file.size) return bad("Choose an image first.");
    return write.setCover(s, ownerId, kind === "series" ? "series" : "book", id, await file.arrayBuffer());
  });
}
export async function removeCover(kind: "book" | "series", id: string): Promise<Result> {
  return change((s, ownerId) => write.setCover(s, ownerId, kind === "series" ? "series" : "book", id, null));
}

// --- Reading -----------------------------------------------------------------

export type ReadingChoices = { positive: string[]; negative: string[]; reasons: string[]; subscriptions: { value: string; label: string }[] };

/** Tags and subscriptions to offer in the reading form, asked for when it opens. */
export async function readingChoices(): Promise<Result<ReadingChoices>> {
  return asOwner(async (s) => {
    await write.ensureStarterTerms(s);
    const [terms, subs] = await Promise.all([loadTerms(s), loadSubscriptions(s)]);
    const of = (kind: string) => terms.filter((t) => t.kind === kind).map((t) => t.name);
    return ok({ positive: of("positive"), negative: of("negative"), reasons: of("dnf_reason"), subscriptions: subs.map((x) => ({ value: x.id, label: x.name })) });
  });
}

export async function changeState(bookId: string, to: BookState, today: string, newId: string) {
  return change((s) => write.changeState(s, bookId, to, today, newId));
}
export async function saveReading(bookId: string, readingId: string, draft: write.ReadingDraft) {
  return change((s) => write.saveReading(s, bookId, readingId, draft));
}
export async function deleteReading(id: string) {
  return change((s) => write.deleteReading(s, id));
}
export async function setTbr(bookId: string, wanted: boolean) {
  return change((s) => write.setTbr(s, bookId, Boolean(wanted)));
}
export async function orderTbr(ids: string[]) {
  return change((s) => write.orderTbr(s, ids));
}

// --- Copies, loans, holds, subscriptions, clubs, series installments, quotes ----

export async function saveRecord(kind: RecordKind, id: string, draft: unknown) {
  return change((s) => write.saveRecord(s, kind, id, draft));
}
export async function deleteRecord(kind: RecordKind, id: string) {
  return change((s) => write.deleteRecord(s, kind, id));
}
export async function returnLoan(id: string, on: string | null) {
  return change((s) => write.returnLoan(s, id, on));
}
export async function renewLoan(id: string, due: string) {
  return change((s) => write.renewLoan(s, id, due));
}
export async function claimHold(id: string, borrowed: string, due: string | null) {
  return change((s) => write.claimHold(s, id, borrowed, due || null));
}
export async function setCurrentSelection(id: string) {
  return change((s) => write.setCurrentSelection(s, id));
}
export async function setSelectionState(id: string, state: "upcoming" | "past") {
  return change((s) => write.setSelectionState(s, id, state));
}
export async function archiveClub(id: string, archived: boolean) {
  return change((s) => write.archiveClub(s, id, Boolean(archived)));
}

// --- Series --------------------------------------------------------------------

export async function saveSeries(id: string, draft: unknown) {
  return change((s) => write.saveSeries(s, id, draft));
}
export async function deleteSeries(id: string) {
  return change((s) => write.deleteSeries(s, id));
}
export async function lookUpSeries(name: string): Promise<Result<SeriesCandidate[]>> {
  return asOwner(async (s) => ok(name.trim() ? await searchSeries(s, name.trim().slice(0, 200)) : []));
}
export async function lookUpInstallments(seriesId: string, sourceId: string): Promise<Result<Suggestion[]>> {
  return asOwner(async (s) => seriesSuggestions(s, seriesId, await loadShelf(s), await seriesInstallments(s, String(sourceId))));
}
export async function acceptInstallments(seriesId: string, chosen: Suggestion[]) {
  return change((s) => acceptSuggestions(s, seriesId, chosen));
}

// --- Tags ------------------------------------------------------------------------

export async function addTerm(input: unknown) {
  return change((s) => write.addTerm(s, input));
}
export async function editTerm(id: string, name: string, aspect: string | null) {
  return change((s) => write.editTerm(s, id, String(name), aspect));
}
export async function deleteTerm(id: string) {
  return change((s) => write.deleteTerm(s, id));
}

// --- Spreadsheet import -------------------------------------------------------------

export type ReadFile = { sheets: Sheet[]; existing: Existing[]; importedKeys: string[] };

export async function readImportFile(form: FormData): Promise<Result<ReadFile>> {
  return asOwner(async (s) => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) return bad("Choose a CSV or XLSX file first.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let sheets: Sheet[];
    try {
      // XLSX files are zips, whatever they're named.
      const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
      if (!zipped && bytes.includes(0)) return bad("That isn’t a CSV or XLSX file. In Google Sheets, use File → Download.");
      sheets = zipped ? readXlsx(bytes) : [{ name: file.name, rows: parseCsv(new TextDecoder().decode(bytes)) }];
    } catch {
      return bad("I couldn’t open that file. In Google Sheets, use File → Download and choose Microsoft Excel or CSV.");
    }
    sheets = sheets.filter((x) => x.rows.length);
    if (!sheets.length) return bad("There are no rows in that file.");
    return ok({ sheets, ...(await importContext(s)) });
  });
}
export async function importRows(batch: ImportBatch): Promise<Result<RowOutcome[]>> {
  return change((s) => runImport(s, batch));
}

// --- Google Sheet sync --------------------------------------------------------------

export type ReadSheet = ReadFile & { spreadsheetId: string; title: string; tabIds: number[] };

/** Opens the owner's sheet so its columns can be matched. Saves nothing. */
export async function readGoogleSheet(link: string): Promise<Result<ReadSheet>> {
  return asOwner(async (s) => {
    const account = accountFromEnv();
    if (!account) return bad("Homegirl’s Google key isn’t set up yet.");
    const spreadsheetId = parseSheetLink(String(link));
    if (!spreadsheetId) return bad("Paste the whole link from your browser’s address bar. It starts with https://docs.google.com/spreadsheets/");
    try {
      const { title, tabs } = await readSpreadsheet(account, spreadsheetId);
      const full = tabs.filter((t) => t.rows.length);
      if (!full.length) return bad("There are no rows in that sheet.");
      return ok({ spreadsheetId, title, tabIds: full.map((t) => t.tabId), sheets: full.map(({ name, rows }) => ({ name, rows })), ...(await importContext(s)) });
    } catch (error) {
      if (error instanceof SheetError) return bad(error.message);
      throw error;
    }
  });
}
export async function chooseSheet(choice: SheetChoice): Promise<Result> {
  return change((s, ownerId) => saveSheetSync(s, ownerId, choice));
}
/** Works for under a minute at a time; "partial" means call again to carry on. */
export async function syncNow(): Promise<Result<{ status: "done" | "partial"; report: SyncReport } | null>> {
  const result = await asOwner((s, ownerId) => syncSheet(s, ownerId, { budgetMs: 40_000 }));
  refresh();
  return result;
}
export async function stopSync(): Promise<Result> {
  return change((s, ownerId) => stopSheetSync(s, ownerId));
}

// --- Fingerprint ----------------------------------------------------------------------

export async function askClaude() {
  return change(async (s) => synthesize(s, await loadShelf(s, { words: true }), { call: synthesisFromEnv(), capUsd: synthesisCap() }));
}
export async function answerClaim(input: unknown) {
  return change((s) => saveFeedback(s, input));
}
export async function undoAnswer(key: string) {
  return change((s) => removeFeedback(s, String(key)));
}

// --- Judge a Book by Its Cover -----------------------------------------------------------

export async function drawCovers(options: unknown) {
  return asOwner((s) => discovery.draw(s, options));
}
export async function revealCover(key: string) {
  return asOwner((s) => discovery.reveal(s, String(key)));
}
export async function markCover(key: string, state: "saved" | "dismissed" | "shown") {
  return asOwner((s) => discovery.markPick(s, String(key), state));
}
export async function addCover(key: string) {
  return asOwner((s, ownerId) => discovery.addPick(s, ownerId, String(key)));
}

// --- Preferences ----------------------------------------------------------------------------

export async function rememberView(prefs: ShelfPrefs): Promise<void> {
  const clean: ShelfPrefs = {
    ...(prefs.view === "table" || prefs.view === "gallery" ? { view: prefs.view } : {}),
    ...(SORTS.some((s) => s.value === prefs.sort) ? { sort: prefs.sort } : {}),
  };
  await setPreference(SHELF_PREFS_KEY, clean);
}
