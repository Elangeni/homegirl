export type Searchable = {
  name: string;
  designer: string;
  patternNumber: string | null;
  category: string | null;
  sizeRange: string | null;
  audience: string | null;
};

/** Search across name, designer, number, category and size range. Every word must match. */
export function searchLibrary<T extends Searchable>(entries: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((e) => {
    const haystack = [e.name, e.designer, e.patternNumber, e.category, e.sizeRange, e.audience]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}
