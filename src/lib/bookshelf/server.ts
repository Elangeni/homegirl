import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { loadBook, loadClubs, loadHolds, loadSeries, loadShelf, loadSubscriptions, loadTerms } from "./data";
import { ProviderError } from "./providers";
import { bad, ensureStarterTerms, type Result } from "./write";

/** The signed-in owner's client. Every page read and every action goes through here. */
export const shelfClient = cache(async (): Promise<{ supabase: SupabaseClient; ownerId: string }> => {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) throw new Error("Supabase isn't connected.");
  return { supabase, ownerId: owner.id };
});

/** Reads shared within one request, so a page's sections don't each ask again. */
export const readShelf = cache(async () => loadShelf((await shelfClient()).supabase));
export const readTerms = cache(async () => {
  const { supabase } = await shelfClient();
  await ensureStarterTerms(supabase);
  return loadTerms(supabase);
});
export const readSeries = cache(async () => loadSeries((await shelfClient()).supabase));
export const readClubs = cache(async () => loadClubs((await shelfClient()).supabase));
export const readSubscriptions = cache(async () => loadSubscriptions((await shelfClient()).supabase));
export const readHolds = cache(async () => loadHolds((await shelfClient()).supabase));
export const readBook = cache(async (id: string) => loadBook((await shelfClient()).supabase, id));

/** Today where the owner is. The browser leaves its time zone in a cookie; until it has, this is UTC. */
export const todayHere = cache(async (): Promise<string> => {
  await io();
  const zone = (await cookies()).get("tz")?.value;
  const format = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  try {
    return format(zone ? decodeURIComponent(zone) : "UTC");
  } catch {
    return format("UTC");
  }
});

/** Names to suggest while typing: every category, author and series in use. */
export const readVocabulary = cache(async () => {
  const [terms, books, series] = await Promise.all([readTerms(), readShelf(), readSeries()]);
  const of = (kind: string) => terms.filter((t) => t.kind === kind).map((t) => t.name);
  return {
    genre: of("genre"),
    subgenre: of("subgenre"),
    trope: of("trope"),
    mood: of("mood"),
    positive: of("positive"),
    negative: of("negative"),
    dnf_reason: of("dnf_reason"),
    authors: [...new Set(books.flatMap((b) => b.authors))].sort((a, b) => a.localeCompare(b)),
    series: series.map((s) => s.name),
  };
});
export type Vocabulary = Awaited<ReturnType<typeof readVocabulary>>;

/** Runs an action as the owner. Expected problems come back as a message; the rest don't leak detail. */
export async function asOwner<T>(work: (supabase: SupabaseClient, ownerId: string) => Promise<Result<T>>): Promise<Result<T>> {
  const { supabase, ownerId } = await shelfClient();
  try {
    return await work(supabase, ownerId);
  } catch (error) {
    if (error instanceof ProviderError) return bad(error.message);
    console.error("Bookshelf:", error instanceof Error ? error.message : error);
    return bad("That didn’t save. Check your connection and try again.");
  }
}
