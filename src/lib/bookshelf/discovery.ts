/**
 * Judge a Book by Its Cover. The browser is sent covers and nothing else; the title, and
 * why a book was picked, stay on the server until the owner asks to see them.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { check, isId, loadShelf, loadTerms, readAll } from "./data";
import { fingerprint, type Pattern } from "./fingerprint";
import { ACCESS_KINDS, findDuplicates, hasFinished, labelOf, latestRating, openReading, type ShelfBook } from "./model";
import { ProviderError, bookDetails, cached, fetchCover, fetchJson, toMatch, type Match } from "./providers";
import { subjectFor } from "./subjects";
import { BookSchema, bad, createBook, ok, parse, setCover, setTbr, type Result } from "./write";

export const HAND = 8;

export const MOODS: { name: string; subjects: string[] }[] = [
  { name: "Cozy", subjects: ["cozy mystery", "friendship", "humorous fiction"] },
  { name: "Adventurous", subjects: ["adventure and adventurers", "quests (expeditions)"] },
  { name: "Funny", subjects: ["humorous fiction", "humor"] },
  { name: "Dark", subjects: ["horror", "gothic", "dark fantasy"] },
  { name: "Romantic", subjects: ["love stories", "romance"] },
  { name: "Tense", subjects: ["suspense", "psychological thriller"] },
  { name: "Magical", subjects: ["magic", "fairy tales", "magic realism"] },
  { name: "Thoughtful", subjects: ["literary fiction", "philosophy", "essays"] },
  { name: "Heartbreaking", subjects: ["grief", "loss (psychology)", "family life"] },
];

export type Payload = {
  title: string;
  subtitle: string | null;
  authors: string[];
  published: string | null;
  pageCount: number | null;
  reason: string;
  match: Match | null;
};
type Candidate = { key: string; cover: string; payload: Payload };
/** All the browser gets before a reveal. */
export type BlindCover = { key: string; cover: string };

export const DrawSchema = z.object({
  mode: z.enum(["shelf", "new"]),
  genre: z.string().max(100).default(""),
  subgenre: z.string().max(100).default(""),
  mood: z.string().max(100).default(""),
  /** Let finished and dismissed books back in. */
  again: z.boolean().default(false),
});
export type DrawOptions = z.infer<typeof DrawSchema>;

export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The owner's own books worth pulling off the shelf: not finished, not open, not turned away. */
export function shelfCandidates(books: ShelfBook[], options: Pick<DrawOptions, "genre" | "subgenre" | "mood" | "again">, dismissed: Set<string>): ShelfBook[] {
  return books.filter((b) => {
    if (!b.cover || openReading(b)) return false;
    if (options.genre && !b.genres.includes(options.genre)) return false;
    if (options.subgenre && !b.subgenres.includes(options.subgenre)) return false;
    if (options.mood && !b.moods.includes(options.mood)) return false;
    if (options.again) return true;
    if (hasFinished(b) || dismissed.has(`book:${b.id}`)) return false;
    // A book put down stays put down unless the owner said they might go back.
    return b.tbr !== null || !b.readings.some((r) => r.status === "dnf" && r.dnfRevisit !== "yes" && r.dnfRevisit !== "maybe");
  });
}

export function shelfReason(b: ShelfBook): string {
  const have = b.access.find((a) => !a.returnedOn);
  const where = b.tbr !== null ? "It’s on your to-be-read list" : hasFinished(b) ? `You’ve finished it before${latestRating(b) ? ` and gave it ${latestRating(b)} stars` : ""}` : "It’s on your shelf and you haven’t finished it";
  return have ? `${where}, and you have it: ${labelOf(ACCESS_KINDS, have.kind).toLowerCase()}.` : `${where}.`;
}

export type Lead = { subject: string; reason: string };

/** What to look for, and why: the owner's filters first, then their fingerprint, then their shelf, then a wide net. */
export function leadsFor(options: Pick<DrawOptions, "genre" | "subgenre" | "mood">, patterns: Pattern[], books: ShelfBook[], random: () => number = Math.random): Lead[] {
  const asked = [options.genre, options.subgenre].filter(Boolean);
  if (asked.length || options.mood) {
    const leads = asked.map((name) => ({ subject: subjectFor(name), reason: `You asked for ${name.toLowerCase()}.` }));
    const mood = MOODS.find((m) => m.name === options.mood);
    if (mood) leads.push(...mood.subjects.map((s) => ({ subject: s, reason: `You asked for something ${mood.name.toLowerCase()}; it’s catalogued under “${s}”.` })));
    return leads;
  }
  const liked = patterns.filter((p) => (p.kind === "enjoy" || p.kind === "rare_but_loved") && p.trait !== "author");
  if (liked.length)
    return shuffle(liked, random)
      .slice(0, 3)
      .map((p) => ({ subject: subjectFor(p.name), reason: `Your ${p.name.toLowerCase()} books average ${p.average!.toFixed(1)} stars across ${p.rated} rating${p.rated === 1 ? "" : "s"}.` }));
  const counts = new Map<string, number>();
  for (const b of books) for (const g of b.genres) counts.set(g, (counts.get(g) ?? 0) + 1);
  const common = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (common.length) return shuffle(common, random).slice(0, 3).map(([g, n]) => ({ subject: subjectFor(g), reason: `${g} is one of the genres on your shelf (${n} book${n === 1 ? "" : "s"}).` }));
  return shuffle(["fantasy", "mystery", "historical fiction", "science fiction", "romance", "literary fiction"], random)
    .slice(0, 3)
    .map((s) => ({ subject: s, reason: `A wide net: it’s catalogued under ${s}. This gets more personal as you rate books.` }));
}

/** Not on the shelf, not dismissed, saved or added; ones shown lately go to the back. */
export function freshPicks(found: { match: Match; reason: string }[], shelf: ShelfBook[], states: Map<string, string>, again: boolean, random: () => number = Math.random): Candidate[] {
  const seen = new Set<string>();
  const usable = found.filter(({ match }) => {
    const key = `${match.provider}:${match.key}`;
    if (!match.cover || seen.has(key)) return false;
    seen.add(key);
    const state = states.get(key);
    if (state === "added" || state === "saved" || (state === "dismissed" && !again)) return false;
    const mine = findDuplicates({ title: match.title, author: match.authors[0], provider: match.provider, providerKey: match.key }, shelf);
    return again ? mine.every(hasFinished) : !mine.length;
  });
  const order = shuffle(usable, random);
  const shown = (m: Match) => states.get(`${m.provider}:${m.key}`) === "shown";
  return [...order.filter((u) => !shown(u.match)), ...order.filter((u) => shown(u.match))].map(({ match, reason }) => ({
    key: `${match.provider}:${match.key}`,
    cover: match.cover!.replace(/-[SM]\.jpg$/, "-L.jpg"),
    payload: { title: match.title, subtitle: match.subtitle, authors: match.authors, published: match.published, pageCount: match.pageCount, reason, match },
  }));
}

async function pickStates(supabase: SupabaseClient): Promise<Map<string, string>> {
  const rows = await readAll<{ item_key: string; state: string }>("earlier picks", (from, to) => supabase.from("discovery_picks").select("item_key, state").order("item_key").range(from, to));
  return new Map(rows.map((r) => [r.item_key, r.state]));
}

async function hiddenClaims(supabase: SupabaseClient) {
  const { data } = await supabase.from("fingerprint_feedback").select("claim_key");
  return new Set((data ?? []).map((f) => f.claim_key as string));
}

export type Drawn = { covers: BlindCover[]; note: string | null };

export async function draw(supabase: SupabaseClient, raw: unknown): Promise<Result<Drawn>> {
  const input = parse(DrawSchema, raw);
  if (!input.ok) return input;
  const options = input.value;
  const [shelf, states] = await Promise.all([loadShelf(supabase), pickStates(supabase)]);
  let picks: Candidate[];
  let note: string | null = null;

  if (options.mode === "shelf") {
    const dismissed = new Set([...states].filter(([, s]) => s === "dismissed").map(([k]) => k));
    const candidates = shelfCandidates(shelf, options, dismissed);
    const order = shuffle(candidates).sort((a, b) => Number(states.has(`book:${a.id}`)) - Number(states.has(`book:${b.id}`)));
    picks = order.map((b) => ({
      key: `book:${b.id}`,
      cover: b.cover!,
      payload: { title: b.title, subtitle: b.subtitle, authors: b.authors, published: b.published, pageCount: b.pageCount, reason: shelfReason(b), match: null },
    }));
    const coverless = shelf.filter((b) => !b.cover && !hasFinished(b) && !openReading(b)).length;
    if (!picks.length) note = coverless ? `Nothing to show with a cover. ${coverless} unfinished book${coverless === 1 ? " has" : "s have"} no cover yet.` : "Nothing unfinished matches. Try other filters, or discover something new.";
  } else {
    const terms = await loadTerms(supabase);
    const leads = leadsFor(options, fingerprint(shelf, terms, await hiddenClaims(supabase)).patterns, shelf);
    const day = new Date().toISOString().slice(0, 10);
    const found: { match: Match; reason: string }[] = [];
    let failure: unknown = null;
    // A few different shuffles a day per subject: enough variety, few requests.
    const variant = Math.floor(Math.random() * 3);
    for (const lead of leads) {
      try {
        const docs = await cached(supabase, `discover:${lead.subject}:${day}:${variant}`, 86_400_000, async () => {
          const q = `subject:"${lead.subject}" language:eng readinglog_count:[15 TO *]`;
          const p = new URLSearchParams({ q, sort: "random", limit: "60", fields: "key,title,subtitle,author_name,cover_i,cover_edition_key,first_publish_year,number_of_pages_median" });
          const answer = (await fetchJson(`https://openlibrary.org/search.json?${p}`)) as { docs?: unknown[] } | null;
          return (answer?.docs ?? []).map(toMatch).filter((m) => m?.cover);
        });
        found.push(...docs.flatMap((match) => (match ? [{ match, reason: lead.reason }] : [])));
      } catch (error) {
        failure = error;
      }
    }
    // Filters asked for together should agree; when both did find books, prefer the overlap.
    const asked = leads.length > 1 && options.genre && options.subgenre && !options.mood;
    const counts = new Map<string, number>();
    for (const f of found) counts.set(f.match.key, (counts.get(f.match.key) ?? 0) + 1);
    const overlap = asked ? found.filter((f) => counts.get(f.match.key)! > 1) : [];
    picks = freshPicks(overlap.length >= HAND ? overlap : found, shelf, states, options.again);
    if (!found.length && failure) return bad(failure instanceof ProviderError ? failure.message : "Couldn’t reach the book service. Shopping your own shelf still works.");
    if (!picks.length) note = "No covers for that combination. Try fewer filters.";
  }

  const hand = picks.slice(0, HAND);
  if (hand.length) {
    const { error } = await supabase
      .from("discovery_picks")
      .upsert(hand.map((p) => ({ item_key: p.key, state: "shown", payload: p.payload, shown_at: new Date().toISOString() })), { onConflict: "owner_id,item_key" });
    check("keep these picks", error);
  }
  return ok({ covers: hand.map(({ key, cover }) => ({ key, cover })), note });
}

export type Revealed = Omit<Payload, "match"> & { bookId: string | null; description: string | null; genres: string[]; link: string | null; onTbr: boolean };

async function readPick(supabase: SupabaseClient, key: string): Promise<{ state: string; payload: Payload } | null> {
  const { data, error } = await supabase.from("discovery_picks").select("state, payload").eq("item_key", key).maybeSingle();
  check("read that pick", error);
  return data as { state: string; payload: Payload } | null;
}
const ownId = (key: string) => (key.startsWith("book:") && isId(key.slice(5)) ? key.slice(5) : null);

export async function reveal(supabase: SupabaseClient, key: string): Promise<Result<Revealed>> {
  const pick = await readPick(supabase, key);
  if (!pick) return bad("That cover isn’t in this selection any more.");
  await supabase.from("discovery_picks").update({ revealed: true }).eq("item_key", key);
  const { match, ...shown } = pick.payload;
  const own = ownId(key);
  if (own) {
    const { data } = await supabase.from("books").select("description, tbr_entries(book_id), book_term_links(book_terms(kind, name))").eq("id", own).maybeSingle();
    const row = data as unknown as { description: string | null; tbr_entries: unknown; book_term_links: { book_terms: { kind: string; name: string } }[] } | null;
    if (!row) return bad("That book isn’t on your shelf any more.");
    return ok({
      ...shown,
      bookId: own,
      description: row.description,
      genres: row.book_term_links.filter((l) => l.book_terms.kind === "genre").map((l) => l.book_terms.name),
      link: null,
      onTbr: Array.isArray(row.tbr_entries) ? row.tbr_entries.length > 0 : Boolean(row.tbr_entries),
    });
  }
  // The synopsis is a bonus; without it the title, author and reason still show.
  const details = match ? await bookDetails(supabase, match).catch(() => null) : null;
  return ok({ ...shown, bookId: null, description: details?.description ?? null, genres: details?.genres ?? [], link: details?.link.url ?? null, onTbr: false });
}

export async function markPick(supabase: SupabaseClient, key: string, state: "saved" | "dismissed" | "shown"): Promise<Result> {
  if (!["saved", "dismissed", "shown"].includes(state)) return bad("Choose what to do with it.");
  const { data, error } = await supabase.from("discovery_picks").update({ state }).eq("item_key", key).select("item_key");
  check("save that", error);
  return data?.length ? ok(undefined) : bad("That cover isn’t in this selection any more.");
}

/** Adds a pick to the to-be-read list, making the book first if it isn't on the shelf. */
export async function addPick(supabase: SupabaseClient, ownerId: string, key: string): Promise<Result<string>> {
  const pick = await readPick(supabase, key);
  if (!pick) return bad("That cover isn’t in this selection any more.");
  let id = ownId(key);
  if (!id) {
    const match = pick.payload.match;
    if (!match) return bad("That cover isn’t in this selection any more.");
    const mine = findDuplicates({ title: match.title, author: match.authors[0], provider: match.provider, providerKey: match.key }, await loadShelf(supabase))[0];
    if (mine) id = mine.id;
    else {
      const d = await bookDetails(supabase, match).catch(() => null);
      const draft = {
        title: match.title,
        subtitle: d?.subtitle ?? match.subtitle,
        description: d?.description ?? null,
        isbn: d?.isbn ?? null,
        published: d?.published ?? match.published,
        pageCount: d?.pageCount ?? match.pageCount,
        authors: match.authors,
        genres: d?.genres ?? [],
        subgenres: d?.subgenres ?? [],
        tropes: d?.tropes ?? [],
        moods: [],
        links: d ? [d.link] : [],
        series: d?.series ? [d.series] : [],
        provider: match.provider,
        providerKey: match.key,
      };
      // Everything here came from the source, so nothing is marked as the owner's.
      const made = await createBook(supabase, crypto.randomUUID(), draft, { prefill: parsedPrefill(draft), tbr: true });
      if (!made.ok) return made;
      id = made.value;
      const bytes = match.cover ? await fetchCover(match.cover) : null;
      if (bytes) await setCover(supabase, ownerId, "book", id, bytes, { manual: false }).catch(() => null);
    }
  }
  const wanted = await setTbr(supabase, id, true);
  if (!wanted.ok) return wanted;
  await supabase.from("discovery_picks").update({ state: "added" }).eq("item_key", key);
  return ok(id);
}

/** A draft as it will be after cleaning, so comparing the two finds no "edits". */
export function parsedPrefill(draft: unknown): Record<string, unknown> | null {
  const r = parse(BookSchema, draft);
  return r.ok ? r.value : null;
}

export async function savedPicks(supabase: SupabaseClient): Promise<BlindCover[]> {
  const { data, error } = await supabase.from("discovery_picks").select("item_key, payload").eq("state", "saved").order("shown_at", { ascending: false }).limit(60);
  check("read your saved covers", error);
  const rows = (data ?? []) as { item_key: string; payload: Payload }[];
  const own = rows.flatMap((r) => ownId(r.item_key) ?? []);
  const books = own.length ? ((await supabase.from("books").select("id, cover_path").in("id", own)).data ?? []) : [];
  const covers = new Map(books.map((b) => [b.id as string, b.cover_path as string | null]));
  return rows.flatMap((r) => {
    const id = ownId(r.item_key);
    const cover = id ? (covers.get(id) ? `/bookshelf/cover/book/${id}` : null) : (r.payload.match?.cover?.replace(/-[SM]\.jpg$/, "-L.jpg") ?? null);
    return cover ? [{ key: r.item_key, cover }] : [];
  });
}
