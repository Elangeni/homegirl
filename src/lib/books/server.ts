import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { isPlausibleYear, isTallyId, plausibleYears } from "./model";

export type YearCounts = Record<number, number>;
export type CountResult = { ok: true; year: number; count: number } | { ok: false; message: string };

/** Totals for every year a device could be in right now; the page picks its local one. */
export async function readCounts(): Promise<YearCounts> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  const years = plausibleYears();
  if (!supabase) return Object.fromEntries(years.map((y) => [y, 0]));
  const counts = await Promise.all(
    years.map(async (year) => {
      const { count } = await supabase
        .from("book_tallies")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", owner.id)
        .eq("year", year);
      return [year, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(counts);
}

async function countFor(supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>, ownerId: string, year: number) {
  const { count, error } = await supabase
    .from("book_tallies")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", ownerId)
    .eq("year", year);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** One more book this year. Pressing twice with the same id counts once. */
export async function addTally(id: unknown, year: unknown): Promise<CountResult> {
  const owner = await requireOwner();
  if (!isTallyId(id) || typeof year !== "number" || !isPlausibleYear(year)) return { ok: false, message: "That didn’t count. Try again." };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase isn't connected." };
  const { error } = await supabase
    .from("book_tallies")
    .upsert({ id, owner_id: owner.id, year }, { onConflict: "id", ignoreDuplicates: true });
  if (error) return { ok: false, message: "That didn’t count. Try again." };
  return { ok: true, year, count: await countFor(supabase, owner.id, year) };
}

/** Takes back one press, by its id. */
export async function removeTally(id: unknown, year: unknown): Promise<CountResult> {
  const owner = await requireOwner();
  if (!isTallyId(id) || typeof year !== "number" || !isPlausibleYear(year)) return { ok: false, message: "Couldn’t undo that." };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase isn't connected." };
  const { error } = await supabase.from("book_tallies").delete().eq("owner_id", owner.id).eq("id", id);
  if (error) return { ok: false, message: "Couldn’t undo that." };
  return { ok: true, year, count: await countFor(supabase, owner.id, year) };
}
