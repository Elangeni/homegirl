/** Series order and release dates from Wikidata, offered one by one for the owner to accept. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { check, isId, loadSeries, type Series } from "./data";
import { formatDate, isPartialDate, nameKey, type ShelfBook } from "./model";
import type { Installment } from "./providers";
import { bad, ok, parse, refused, type Result } from "./write";

export type Suggestion = {
  /** The listed installment this is about, or null for one not listed yet. */
  entryId: string | null;
  title: string;
  number: number | null;
  releaseDate: string | null;
  /** What accepting it would do, in words. */
  change: string;
};

/** What the source says that the list doesn't. Installments entered by hand only gain what they're missing. */
export function suggestInstallments(series: Series, titles: Map<string, string>, found: Installment[]): Suggestion[] {
  const listed = series.entries.map((e) => ({ ...e, key: nameKey((e.bookId && titles.get(e.bookId)) || e.title || "") }));
  return found.flatMap((f): Suggestion[] => {
    const key = nameKey(f.title);
    const same = listed.find((e) => e.key === key) ?? (f.number !== null ? listed.find((e) => e.number === f.number && e.key && (e.key.startsWith(key) || key.startsWith(e.key))) : undefined);
    if (!same) {
      const bits = [f.number === null ? null : `as number ${f.number}`, f.releaseDate ? `released ${formatDate(f.releaseDate)}` : null].filter(Boolean);
      return [{ entryId: null, ...f, change: `Add it to the list${bits.length ? `, ${bits.join(", ")}` : ""}` }];
    }
    const number = same.number === null && f.number !== null ? f.number : null;
    const hand = same.origin === "manual" && !same.bookId;
    const date = f.releaseDate && f.releaseDate !== same.releaseDate && (!same.releaseDate || !hand) ? f.releaseDate : null;
    if (number === null && !date) return [];
    const bits = [number === null ? null : `number it ${number}`, date ? `set its release date to ${formatDate(date)}` : null].filter(Boolean).join(" and ");
    return [{ entryId: same.id, title: f.title, number, releaseDate: date, change: bits[0].toUpperCase() + bits.slice(1) }];
  });
}

export async function seriesSuggestions(supabase: SupabaseClient, seriesId: string, shelf: ShelfBook[], found: Installment[]): Promise<Result<Suggestion[]>> {
  const series = isId(seriesId) ? (await loadSeries(supabase, seriesId))[0] : null;
  if (!series) return bad("That series doesn’t exist any more.");
  return ok(suggestInstallments(series, new Map(shelf.map((b) => [b.id, b.title])), found));
}

const AcceptSchema = z
  .array(
    z.object({
      entryId: z.string().refine(isId).nullable(),
      title: z.string().trim().min(1).max(500),
      number: z.number().min(0).max(9999).nullable(),
      releaseDate: z.string().refine(isPartialDate).nullable(),
    }),
  )
  .min(1, "Tick something to add first.")
  .max(300);

export async function acceptSuggestions(supabase: SupabaseClient, seriesId: string, raw: unknown): Promise<Result<number>> {
  const input = parse(AcceptSchema, raw);
  if (!input.ok) return input;
  const series = isId(seriesId) ? (await loadSeries(supabase, seriesId))[0] : null;
  if (!series) return bad("That series doesn’t exist any more.");
  const have = new Set(series.entries.flatMap((e) => (e.title ? [nameKey(e.title)] : [])));
  let saved = 0;
  for (const s of input.value) {
    if (s.entryId) {
      const change = { ...(s.number === null ? {} : { number: s.number }), ...(s.releaseDate ? { release_date: s.releaseDate } : {}) };
      const { error } = await supabase.from("series_entries").update(change).eq("id", s.entryId).eq("series_id", seriesId);
      check("save the installment", error);
    } else {
      // Pressing twice, or accepting the same list again, adds nothing.
      if (have.has(nameKey(s.title))) continue;
      have.add(nameKey(s.title));
      const { error } = await supabase.from("series_entries").insert({ series_id: seriesId, title: s.title, number: s.number, release_date: s.releaseDate, origin: "wikidata" });
      const stop = refused(error);
      if (stop) return stop;
    }
    saved++;
  }
  return ok(saved);
}
