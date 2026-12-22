// Local development only: fills The Bookshelf for a separate demo reader, through the real
// code, so its pages can be looked at with something on them. Everything about the reading
// (dates, ratings, thoughts) is made up. Refuses to run against anything but localhost.
//
//   node --env-file=.env.local scripts/bookshelf-demo.ts [--covers]
//
// --covers also fetches cover images from Open Library, one a second.
// Test sign-in: demo-reader@example.com / local-dev-only-password
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const { createClient } = await import("@supabase/supabase-js");
const w = await import("../src/lib/bookshelf/write.ts");
const { loadSeries } = await import("../src/lib/bookshelf/data.ts");
const { searchBooks, fetchCover } = await import("../src/lib/bookshelf/providers.ts");
const { confidentMatch } = await import("../src/lib/bookshelf/enrich.ts");

const READER = { email: "demo-reader@example.com", password: "local-dev-only-password" };
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  console.error("Refusing: NEXT_PUBLIC_SUPABASE_URL isn't a local stack.");
  process.exit(1);
}
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
// Start over each time: only ever this demo account.
const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
const old = users.users.find((u) => u.email === READER.email);
if (old) await admin.auth.admin.deleteUser(old.id);
const made = await admin.auth.admin.createUser({ ...READER, email_confirm: true });
if (made.error) throw made.error;
const reader = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
const signedIn = await reader.auth.signInWithPassword(READER);
if (signedIn.error) throw signedIn.error;
await w.ensureStarterTerms(reader);

const must = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

type Read = [status: "finished" | "dnf" | "reading" | "paused", ended: number | string | null, rating: number | null, extra?: object];
// title, author, genres, subgenres, tropes, series, reads, to-be-read?
const BOOKS: [string, string, string[], string[], string[], [string, number] | null, Read[], boolean?][] = [
  ["The Fifth Season", "N. K. Jemisin", ["Fantasy"], ["Epic fantasy"], ["Chosen family", "Morally grey hero"], ["The Broken Earth", 1], [["finished", 400, 5, { review: "The second-person chapters won me over completely.\n\nI want to read it again already.", positive: ["Rich worldbuilding", "Clever magic system"] }]]],
  ["The Obelisk Gate", "N. K. Jemisin", ["Fantasy"], ["Epic fantasy"], ["Chosen family"], ["The Broken Earth", 2], [["finished", 210, 4.5, { positive: ["Rich worldbuilding"] }]]],
  ["The Stone Sky", "N. K. Jemisin", ["Fantasy"], ["Epic fantasy"], [], ["The Broken Earth", 3], [], true],
  ["A Wizard of Earthsea", "Ursula K. Le Guin", ["Fantasy", "Young adult"], ["Epic fantasy"], ["Coming of age", "Magic school"], ["Earthsea", 1], [["finished", "2019", 4], ["finished", 90, 5, { review: "Better the second time.", positive: ["Beautiful writing", "Soft, mysterious magic"] }]]],
  ["The Tombs of Atuan", "Ursula K. Le Guin", ["Fantasy", "Young adult"], ["Epic fantasy"], ["Coming of age"], ["Earthsea", 2], [["reading", null, null, { progress: 112, progressUnit: "page", format: "physical" }]]],
  ["Pride and Prejudice", "Jane Austen", ["Classics", "Romance"], [], ["Enemies to lovers"], null, [["finished", "2018", 5], ["finished", 300, 5, { positive: ["Great banter", "Believable romance"] }]]],
  ["Persuasion", "Jane Austen", ["Classics", "Romance"], [], ["Second chance"], null, [["finished", 150, 4.5, { positive: ["Slow-burn romance"] }]]],
  ["Emma", "Jane Austen", ["Classics", "Romance"], [], [], null, [], true],
  ["Dracula", "Bram Stoker", ["Classics", "Horror"], ["Gothic"], ["Vampires"], null, [["finished", 60, 3, { negative: ["Dragged in the middle"] }]]],
  ["Frankenstein", "Mary Shelley", ["Classics", "Horror"], ["Gothic"], [], null, [["finished", 45, 4]]],
  ["Carmilla", "Joseph Sheridan Le Fanu", ["Classics", "Horror"], ["Gothic"], ["Vampires"], null, [], true],
  ["Moby Dick", "Herman Melville", ["Classics"], [], [], null, [["dnf", 120, null, { dnfReasons: ["Slow pacing", "Not in the right mood"], dnfFeeling: "not_in_mood", dnfRevisit: "maybe", dnfWhere: "Chapter 32" }]]],
  ["Wuthering Heights", "Emily Brontë", ["Classics", "Romance"], ["Gothic"], [], null, [["dnf", 230, 2, { dnfReasons: ["Uninteresting characters"], dnfFeeling: "disliked", dnfRevisit: "no", negative: ["Too bleak"] }]]],
  ["The Hound of the Baskervilles", "Arthur Conan Doyle", ["Mystery", "Classics"], ["Detective"], [], null, [["finished", 20, 4]]],
  ["The Murder of Roger Ackroyd", "Agatha Christie", ["Mystery"], ["Detective"], ["Unreliable narrator"], null, [["finished", 170, 4.5, { positive: ["Great twist"] }]]],
  ["And Then There Were None", "Agatha Christie", ["Mystery"], ["Detective"], ["Locked room"], null, [["finished", 12, 4.5, { positive: ["Great twist", "Gripping plot"], format: "audiobook", source: "library" }]]],
  ["The Mysterious Affair at Styles", "Agatha Christie", ["Mystery"], ["Detective"], [], null, [], true],
  ["Anne of Green Gables", "L. M. Montgomery", ["Classics", "Children’s"], [], ["Found family", "Coming of age"], null, [["finished", 260, 4]]],
  ["The Secret Garden", "Frances Hodgson Burnett", ["Classics", "Children’s"], [], ["Found family"], null, [["paused", null, null, { progress: 40, progressUnit: "percent" }]]],
  ["The Time Machine", "H. G. Wells", ["Science fiction", "Classics"], [], ["Time travel"], null, [["finished", 330, 3]]],
  ["The War of the Worlds", "H. G. Wells", ["Science fiction", "Classics"], [], [], null, [["dnf", 310, null, { dnfReasons: ["Repetitive storytelling"], dnfFeeling: "disliked" }]]],
  ["Little Women", "Louisa May Alcott", ["Classics"], [], ["Found family"], null, [], true],
  ["The Picture of Dorian Gray", "Oscar Wilde", ["Classics", "Horror"], ["Gothic"], [], null, [["reading", null, null, { format: "ebook", source: "library" }]]],
  ["Middlemarch", "George Eliot", ["Classics"], [], [], null, [], true],
];

const ids = new Map<string, string>();
for (const [title, author, genres, subgenres, tropes, series, reads, tbr] of BOOKS) {
  const id = randomUUID();
  must(await w.createBook(reader, id, { title, authors: [author], genres, subgenres, tropes, moods: tbr ? ["Cozy"] : [], links: [], series: series ? [{ name: series[0], number: series[1] }] : [] }));
  for (const [status, ended, rating, extra] of reads) {
    const endedOn = typeof ended === "number" ? day(ended) : ended;
    must(await w.saveReading(reader, id, randomUUID(), { status, endedOn, startedOn: typeof ended === "number" ? day(ended + 14) : status === "reading" ? day(9) : null, rating, ...extra }));
  }
  if (tbr) must(await w.setTbr(reader, id, true));
  ids.set(title, id);
}
const book = (title: string) => ids.get(title)!;

must(await w.saveRecord(reader, "access", randomUUID(), { book_id: book("The Picture of Dorian Gray"), kind: "library", format: "ebook", provider: "Demo City Library", borrowed_on: day(16), due_on: day(-5) }));
must(await w.saveRecord(reader, "access", randomUUID(), { book_id: book("Emma"), kind: "physical", format: "physical" }));
must(await w.saveRecord(reader, "hold", randomUUID(), { book_id: book("The Stone Sky"), library: "Demo City Library", format: "audiobook", status: "ready", placed_on: day(30), claim_by: day(-2) }));
must(await w.saveRecord(reader, "hold", randomUUID(), { book_id: book("Middlemarch"), library: "Demo City Library", status: "waiting", placed_on: day(8), estimated_on: day(-40) }));

const sub = randomUUID();
must(await w.saveRecord(reader, "subscription", sub, { name: "Demo Reading Club Unlimited", started_on: day(200), billing_months: 1, currency: "USD" }));
must(await w.saveRecord(reader, "price", randomUUID(), { subscription_id: sub, starts_on: day(200), amount: 0.99, promotional: true, covers_months: 3 }));
must(await w.saveRecord(reader, "price", randomUUID(), { subscription_id: sub, starts_on: day(110), amount: 11.99 }));
const { data: styles } = await reader.from("readings").select("id").eq("book_id", book("Frankenstein")).single();
must(await w.saveReading(reader, book("Frankenstein"), styles!.id, { source: "subscription", subscriptionId: sub }));

const club = randomUUID();
const pick = randomUUID();
must(await w.saveRecord(reader, "club", club, { name: "Demo Tuesday Club", cadence: "First Tuesday of the month", description: "Classics, slowly." }));
must(await w.saveRecord(reader, "selection", pick, { club_id: club, book_id: book("The Picture of Dorian Gray") }));
must(await w.saveRecord(reader, "selection", randomUUID(), { club_id: club, book_id: book("Middlemarch") }));
must(await w.setCurrentSelection(reader, pick));
must(await w.saveRecord(reader, "meeting", randomUUID(), { club_id: club, selection_id: pick, meets_on: day(-9), meets_at: "19:00", location: "The usual café" }));
must(await w.saveRecord(reader, "clubNote", randomUUID(), { club_id: club, selection_id: pick, kind: "question", body: "Is Lord Henry persuading Dorian, or only saying what he already thinks?" }));
must(await w.saveRecord(reader, "quote", randomUUID(), { book_id: book("Pride and Prejudice"), body: "I declare after all there is no enjoyment like reading!", location: "Chapter 11" }));
for (const s of await loadSeries(reader)) if (s.name === "The Broken Earth") await reader.from("series").update({ publication: "complete" }).eq("id", s.id);

let covers = 0;
if (process.argv.includes("--covers"))
  for (const [title, author] of BOOKS) {
    const found = await searchBooks(reader, `${title} ${author}`).catch(() => []);
    const match = confidentMatch(title, author, found) ?? found[0];
    const bytes = match?.cover ? await fetchCover(match.cover) : null;
    if (bytes && (await w.setCover(reader, made.data.user.id, "book", book(title), bytes, { manual: false })).ok) covers++;
  }
console.log(`Demo reader ready: ${BOOKS.length} books, ${covers} covers.`);
