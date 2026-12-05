const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", deg: "°", times: "×",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Visible text of an HTML fragment, paragraphs kept as blank lines. Copied, never rewritten. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|ul|ol)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Stable key for a page URL: lowercase host, no query, fragment or trailing slash. */
export function normalizeUrl(url: string): string {
  const u = new URL(url);
  return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
}

// The library's garment categories (the seed catalog's vocabulary), with the words
// designers use for them. Order matters: "jumpsuit" before "pants", "dress" before "top".
const CATEGORY_RULES: [RegExp, string][] = [
  [/swim|bikini/i, "Swimwear"],
  [/activewear|athletic|sportswear|sports?\s*bras?|legging/i, "Activewear"],
  [/jumpsuit|romper|overall|coverall|playsuit|\bsets?\b|co-?ord/i, "Jumpsuits & sets"],
  [/lingerie|intimate|sleep|pajama|pyjama|robe|(?<!sports? )\bbras?\b|bralette|underwear|knicker/i, "Intimates & sleepwear"],
  
  [/coat|jacket|vest|outerwear|blazer|parka|cape/i, "Outerwear"],
  [/dress/i, "Dresses"],
  [/skirt|skort/i, "Skirts"],
  [/pant|short|trouser|jean|culotte|bottoms/i, "Pants & shorts"],
  [/top|shirt|blouse|\btee\b|tunic|crop|peplum|sweater|sweatshirt|hoodie|cardigan|knitwear/i, "Tops"],
  [/\bbags?\b|tote|purse|\bhats?\b|accessor/i, "Bags & accessories"],
  [/quilt/i, "Quilts"],
];

/** The library category for a designer's label, or null when none or several fit ("Pants, shorts & Skirts"). */
export function mapCategory(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const hits = new Set(CATEGORY_RULES.filter(([pattern]) => pattern.test(raw)).map(([, category]) => category));
  return hits.size === 1 ? [...hits][0] : null;
}

const LETTER_ORDER = ["xxxs", "xxs", "xs", "s", "m", "l", "xl", "xxl", "2xl", "xxxl", "3xl", "4xl", "5xl", "6xl", "7xl"];

/**
 * A size range from a list of size groups, e.g. ["18-20-22-24-26", "8-10-12-14-16"] → "8–26".
 * Number sizes with a suffix (20W, 22W…) form their own range: "10–18, 20W–38W".
 * When the sizes aren't numbers or standard letters, the groups are kept as written.
 */
export function sizeRangeFrom(groups: string[]): string | null {
  const cleaned = groups.map((g) => g.trim()).filter(Boolean);
  if (!cleaned.length) return null;
  const tokens = cleaned.flatMap((g) => g.split(/[-–,/\s]+/).filter(Boolean));
  const numbered = tokens.map((t) => t.match(/^(\d+)([A-Za-z]{0,2})$/));
  if (numbered.every(Boolean)) {
    const bySuffix = new Map<string, number[]>();
    for (const m of numbered as RegExpMatchArray[]) {
      const suffix = m[2].toUpperCase();
      bySuffix.set(suffix, [...(bySuffix.get(suffix) ?? []), Number(m[1])]);
    }
    return [...bySuffix.entries()]
      .sort(([a], [b]) => a.length - b.length || a.localeCompare(b))
      .map(([suffix, n]) => `${Math.min(...n)}${suffix}–${Math.max(...n)}${suffix}`)
      .join(", ");
  }
  const ranks = tokens.map((t) => LETTER_ORDER.indexOf(t.toLowerCase()));
  if (ranks.every((r) => r >= 0)) {
    return `${LETTER_ORDER[Math.min(...ranks)].toUpperCase()}–${LETTER_ORDER[Math.max(...ranks)].toUpperCase()}`;
  }
  return cleaned.join(", ");
}
