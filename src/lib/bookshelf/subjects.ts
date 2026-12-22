/**
 * Library subjects are messy ("Fiction, fantasy, epic", "FICTION / Thrillers"). These
 * rules turn the clear ones into tidy genres and drop everything else, so a suggestion
 * is always something the source actually said.
 */
type Rule = { name: string; when: RegExp; search?: string };

export const GENRES: Rule[] = [
  { name: "Fantasy", when: /\bfantasy\b/i },
  { name: "Science fiction", when: /science fiction|\bsci-?fi\b/i, search: "science fiction" },
  { name: "Romance", when: /\bromance\b|love stories/i },
  { name: "Mystery", when: /\bmyster(y|ies)\b|detective and mystery/i },
  { name: "Thriller", when: /\bthrillers?\b|suspense/i, search: "thriller" },
  { name: "Horror", when: /\bhorror\b/i },
  { name: "Historical fiction", when: /historical fiction|fiction, historical/i },
  { name: "Literary fiction", when: /literary fiction|fiction, literary/i },
  { name: "Young adult", when: /young adult/i },
  { name: "Children’s", when: /juvenile fiction|children's fiction|children's stories/i, search: "juvenile fiction" },
  { name: "Graphic novels", when: /graphic novel|\bcomics\b|\bmanga\b/i, search: "graphic novels" },
  { name: "Short stories", when: /short stories/i },
  { name: "Poetry", when: /\bpoetry\b|\bpoems\b/i },
  { name: "Memoir", when: /\bmemoirs?\b|autobiograph/i, search: "memoir" },
  { name: "Biography", when: /(^|[,/]\s*)biograph(y|ies)\b/i },
  { name: "History", when: /^history$|^history \/|world history/i },
  { name: "Essays", when: /\bessays\b/i },
  { name: "Self-help", when: /self-help|self help/i, search: "self-help" },
  { name: "Science", when: /^science$|popular science/i, search: "popular science" },
  { name: "Cooking", when: /\bcook(ing|ery|books?)\b/i, search: "cooking" },
  { name: "Classics", when: /^classics?$|classic literature/i, search: "classic literature" },
];
export const SUBGENRES: Rule[] = [
  { name: "Epic fantasy", when: /epic fantasy|fantasy, epic|high fantasy/i },
  { name: "Urban fantasy", when: /urban fantasy|fantasy, urban|fantasy, contemporary/i },
  { name: "Cozy fantasy", when: /cozy fantasy/i },
  { name: "Dark fantasy", when: /dark fantasy|fantasy, dark/i },
  { name: "Historical fantasy", when: /historical fantasy|fantasy, historical/i },
  { name: "Paranormal romance", when: /paranormal romance|romance, paranormal/i },
  { name: "Romantasy", when: /romantasy|romantic fantasy|fantasy, romance|romance, fantasy/i, search: "romantic fantasy" },
  { name: "Contemporary romance", when: /contemporary romance|romance, contemporary/i },
  { name: "Historical romance", when: /historical romance|romance, historical/i },
  { name: "Dystopian", when: /dystopia/i, search: "dystopian" },
  { name: "Space opera", when: /space opera/i },
  { name: "Cozy mystery", when: /cozy myster|myster.*, cozy/i },
  { name: "Psychological thriller", when: /psychological (thriller|suspense|fiction)|thrillers, psychological/i, search: "psychological thriller" },
  { name: "Gothic", when: /\bgothic\b/i },
  { name: "Magical realism", when: /magic(al)? realism/i, search: "magic realism" },
  { name: "Mythology retelling", when: /mytholog.*(retell|fiction)|fiction.*mytholog/i, search: "mythology" },
];
export const TROPES: Rule[] = [
  { name: "Time travel", when: /time travel/i },
  { name: "Dragons", when: /\bdragons?\b/i, search: "dragons" },
  { name: "Witches", when: /\bwitch(es|craft)?\b/i, search: "witches" },
  { name: "Vampires", when: /\bvampires?\b/i, search: "vampires" },
  { name: "Ghosts", when: /\bghosts?\b/i, search: "ghosts" },
  { name: "Fairy tale retelling", when: /fairy tales?/i, search: "fairy tales" },
  { name: "Magic school", when: /magic school|schools? of magic|wizards.*school/i, search: "magic schools" },
  { name: "Found family", when: /found family/i },
  { name: "Coming of age", when: /coming of age|bildungsroman/i },
  { name: "Heist", when: /\bheists?\b/i, search: "heists" },
];

const apply = (rules: Rule[], subjects: string[]) => rules.filter((r) => subjects.some((s) => r.when.test(s))).map((r) => r.name);

/** Tidy categories for a source's subjects, ones it repeats first; at most a handful of genres. */
export function genresFrom(subjects: string[]): { genres: string[]; subgenres: string[]; tropes: string[] } {
  const usable = subjects.filter((s) => s.length < 80 && !/^(award|nyt|series|serie):/i.test(s));
  const weight = (r: Rule) => usable.filter((s) => r.when.test(s)).length;
  const genres = GENRES.filter((r) => weight(r)).sort((a, b) => weight(b) - weight(a)).slice(0, 4).map((r) => r.name);
  return { genres, subgenres: apply(SUBGENRES, usable).slice(0, 4), tropes: apply(TROPES, usable).slice(0, 6) };
}

/** The word to search a catalog's subjects with, for one of our names or the owner's own. */
export function subjectFor(name: string): string {
  const rule = [...GENRES, ...SUBGENRES, ...TROPES].find((r) => r.name.toLowerCase() === name.toLowerCase());
  return (rule?.search ?? name).toLowerCase().replace(/["\\]/g, "").replace(/[‘’]/g, "'").trim();
}
