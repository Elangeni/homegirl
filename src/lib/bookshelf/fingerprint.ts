/**
 * The reading fingerprint's measured half: how each characteristic's books compare with
 * the owner's own average. Nothing is guessed; every pattern lists the books behind it,
 * and a pattern resting on few books is only ever called tentative.
 */
import { allReads, type Read } from "./insights";
import type { Aspect, ShelfBook, Term } from "./model";

export type Strength = "strong" | "tentative";
export type PatternKind = "enjoy" | "avoid" | "abandon" | "often_not_loved" | "rare_but_loved";
export type Pattern = {
  key: string;
  kind: PatternKind;
  /** What the characteristic is: "genre", "subgenre", "trope", "author". */
  trait: string;
  name: string;
  strength: Strength;
  rated: number;
  average: number | null;
  /** Average minus the owner's overall average. */
  lift: number | null;
  finished: number;
  dnf: number;
  bookIds: string[];
};

/** A pattern needs this many rated (or, for abandoning, ended) readings to be mentioned, and to be called strong. */
export const TENTATIVE = 3;
export const STRONG = 6;
const LIFT = 0.35;

const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;

export type AspectTally = { aspect: Aspect; liked: { name: string; bookIds: string[] }[]; disliked: { name: string; bookIds: string[] }[] };

export type Fingerprint = {
  ended: number;
  rated: number;
  average: number | null;
  patterns: Pattern[];
  reasons: { name: string; count: number; bookIds: string[] }[];
  aspects: AspectTally[];
  /** Enough to say anything at all. */
  ready: boolean;
};

const TRAITS: { trait: string; of: (b: ShelfBook) => string[] }[] = [
  { trait: "genre", of: (b) => b.genres },
  { trait: "subgenre", of: (b) => b.subgenres },
  { trait: "trope", of: (b) => b.tropes },
  { trait: "author", of: (b) => b.authors },
];

export function fingerprint(books: ShelfBook[], terms: Pick<Term, "kind" | "name" | "aspect">[], hidden: Set<string> = new Set()): Fingerprint {
  const ended = allReads(books).filter((r) => r.reading.status === "finished" || r.reading.status === "dnf");
  const ratings = ended.flatMap((r) => (r.reading.rating === null ? [] : [r.reading.rating]));
  const average = ratings.length ? mean(ratings) : null;
  const patterns: Pattern[] = [];

  for (const { trait, of } of TRAITS) {
    const groups = new Map<string, Read[]>();
    for (const r of ended) for (const name of new Set(of(r.book))) groups.set(name, [...(groups.get(name) ?? []), r]);
    // "Often" and "rarely" are relative to this owner's own mix.
    const sizes = [...groups.values()].map((g) => g.length).sort((a, b) => b - a);
    const often = sizes[Math.floor(sizes.length / 4)] ?? 0;
    for (const [name, reads] of groups) {
      const rs = reads.flatMap((r) => (r.reading.rating === null ? [] : [r.reading.rating]));
      const dnf = reads.filter((r) => r.reading.status === "dnf").length;
      const avg = rs.length ? mean(rs) : null;
      const lift = avg !== null && average !== null ? avg - average : null;
      const base = {
        trait,
        name,
        rated: rs.length,
        average: avg,
        lift,
        finished: reads.length - dnf,
        dnf,
        bookIds: [...new Set(reads.map((r) => r.book.id))],
      };
      const add = (kind: PatternKind, strong: boolean, bookIds = base.bookIds) => {
        const key = `${kind}:${trait}:${name.toLowerCase()}`.slice(0, 200);
        if (!hidden.has(key)) patterns.push({ ...base, key, kind, strength: strong ? "strong" : "tentative", bookIds });
      };
      const distinct = base.bookIds.length;
      if (lift !== null && rs.length >= TENTATIVE && distinct >= 2) {
        const strong = rs.length >= STRONG && Math.abs(lift) >= 0.5;
        if (lift >= LIFT) add("enjoy", strong);
        else if (lift <= -LIFT) add(trait !== "author" && reads.length >= Math.max(often, 4) ? "often_not_loved" : "avoid", strong);
      } else if (lift !== null && trait !== "author" && trait !== "trope" && lift >= 0.5 && ended.length >= 10) {
        // One or two books, both loved: worth a look, never more than tentative.
        add("rare_but_loved", false);
      }
      if (dnf >= 2 && dnf / reads.length >= 0.4 && reads.length >= TENTATIVE)
        add("abandon", reads.length >= STRONG && dnf >= 4, [...new Set(reads.filter((r) => r.reading.status === "dnf").map((r) => r.book.id))]);
    }
  }
  patterns.sort((a, b) => (a.strength === b.strength ? 0 : a.strength === "strong" ? -1 : 1) || Math.abs(b.lift ?? 0) - Math.abs(a.lift ?? 0) || a.name.localeCompare(b.name));

  const tally = (namesOf: (r: Read) => string[]) => {
    const map = new Map<string, Set<string>>();
    for (const r of ended) for (const n of namesOf(r)) map.set(n, (map.get(n) ?? new Set()).add(r.book.id));
    return [...map].map(([name, ids]) => ({ name, bookIds: [...ids] })).sort((a, b) => b.bookIds.length - a.bookIds.length || a.name.localeCompare(b.name));
  };
  const aspectOf = new Map(terms.map((t) => [`${t.kind}:${t.name}`, t.aspect]));
  const liked = tally((r) => r.reading.positive);
  const disliked = tally((r) => r.reading.negative);
  const aspects = (["pacing", "characters", "world", "magic", "romance", "plot", "prose", "feeling"] as Aspect[])
    .map((aspect) => ({
      aspect,
      liked: liked.filter((t) => aspectOf.get(`positive:${t.name}`) === aspect),
      disliked: disliked.filter((t) => aspectOf.get(`negative:${t.name}`) === aspect),
    }))
    .filter((a) => a.liked.length || a.disliked.length);

  return {
    ended: ended.length,
    rated: ratings.length,
    average,
    patterns,
    reasons: tally((r) => r.reading.dnfReasons).map((t) => ({ ...t, count: t.bookIds.length })),
    aspects,
    ready: ratings.length >= 5,
  };
}

export function patternSentence(p: Pattern): string {
  const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const by = p.trait === "author" ? `Books by ${p.name}` : p.name;
  const diff = p.lift === null ? "" : `${Math.abs(p.lift).toFixed(1)} ${p.lift >= 0 ? "above" : "below"} your average`;
  switch (p.kind) {
    case "enjoy":
      return `${by}: ${p.average!.toFixed(1)} stars on average, ${diff} (${n(p.rated, "rating")}).`;
    case "avoid":
      return `${by}: ${p.average!.toFixed(1)} stars on average, ${diff} (${n(p.rated, "rating")}).`;
    case "often_not_loved":
      return `${by}: you read it often (${n(p.finished + p.dnf, "time")}), but it averages ${p.average!.toFixed(1)} stars, ${diff}.`;
    case "rare_but_loved":
      return `${by}: only ${n(p.rated, "rating")} so far, averaging ${p.average!.toFixed(1)} stars. Perhaps worth exploring.`;
    case "abandon":
      return `${by}: put down ${p.dnf} of ${n(p.finished + p.dnf, "time")}.`;
  }
}
