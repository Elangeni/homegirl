/** Taking the bookshelf elsewhere: a reading log for spreadsheets, and a full backup. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { EXPORT_TABLES, readTable, toCsv, type Row } from "../export/tables";
import { ACCESS_KINDS, DNF_FEELINGS, FORMATS, REVISITS, STATES, labelOf, stateOf, type ShelfBook } from "./model";

/** Everything The Bookshelf keeps. Rows refer to each other by id, so relationships survive. */
export const BOOKSHELF_TABLES = [
  "books", "authors", "book_authors", "book_terms", "book_term_links", "tbr_entries", "readings", "reading_term_links", "book_quotes",
  "series", "series_authors", "series_entries", "book_access", "book_holds", "reading_subscriptions", "subscription_prices",
  "book_clubs", "club_selections", "club_meetings", "club_notes", "book_imports", "book_import_rows", "book_sheets", "book_sheet_rows",
  "discovery_picks", "fingerprint_feedback", "reading_syntheses",
];

const LOG_COLUMNS = [
  "Title", "Subtitle", "Author", "Status", "Rating", "Date started", "Date finished", "Genre", "Subgenre", "Tropes", "Mood", "Series", "Number in series",
  "Format", "Source", "Review", "Notes", "What I liked", "What I didn't like", "Why I stopped", "Where I stopped", "Feeling", "Would revisit",
  "Pages", "ISBN", "Published",
];

/** One row per reading, and one for each book with none. The import screen recognizes these headings. */
export function readingLog(books: ShelfBook[]): string {
  const rows: Row[] = [];
  for (const b of [...books].sort((x, y) => x.title.localeCompare(y.title))) {
    const about = {
      Title: b.title,
      Subtitle: b.subtitle,
      Author: b.authors.join("; "),
      Genre: b.genres.join(", "),
      Subgenre: b.subgenres.join(", "),
      Tropes: b.tropes.join(", "),
      Mood: b.moods.join(", "),
      Series: b.series[0]?.name ?? null,
      "Number in series": b.series[0]?.number ?? null,
      Pages: b.pageCount,
      ISBN: b.isbn,
      Published: b.published,
    };
    for (const r of b.readings)
      rows.push({
        ...about,
        Status: labelOf(STATES, r.status),
        Rating: r.rating,
        "Date started": r.startedOn,
        "Date finished": r.endedOn,
        Format: labelOf(FORMATS, r.format),
        Source: labelOf(ACCESS_KINDS, r.source),
        Review: r.review,
        Notes: r.notes,
        "What I liked": r.positive.join(", "),
        "What I didn't like": r.negative.join(", "),
        "Why I stopped": r.dnfReasons.join(", "),
        "Where I stopped": r.dnfWhere,
        Feeling: labelOf(DNF_FEELINGS, r.dnfFeeling),
        "Would revisit": labelOf(REVISITS, r.dnfRevisit),
      });
    if (!b.readings.length) rows.push({ ...about, Status: stateOf(b) === "want" ? labelOf(STATES, "want") : null });
  }
  return toCsv(rows, LOG_COLUMNS);
}

export async function bookshelfTables(supabase: SupabaseClient): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  for (const name of BOOKSHELF_TABLES) out[name] = await readTable(supabase, EXPORT_TABLES.find((t) => t.name === name)!);
  return out;
}
