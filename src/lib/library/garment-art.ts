/**
 * Generic garment illustrations used when a pattern has no verified image.
 * Presentation only: these are never stored as a pattern's cover or line drawing,
 * and never shown as if they depicted the pattern itself.
 */
export type GarmentArt = { src: string; label: string; key: string };

const ART: Record<string, string> = {
  tops: "Generic top illustration",
  pants: "Generic pants illustration",
  skirts: "Generic skirt illustration",
  dresses: "Generic dress illustration",
  jumpsuits: "Generic jumpsuit illustration",
  coats: "Generic coat illustration",
  activewear: "Generic activewear illustration",
  swimwear: "Generic swimwear illustration",
  generic: "Generic clothing illustration",
};

// Library categories and the words designers use, checked in order (activewear before pants,
// jumpsuits before pants, dresses before tops).
const RULES: [RegExp, keyof typeof ART][] = [
  [/swim|bikini/i, "swimwear"],
  [/activewear|athletic|sportswear|sports?\s*bra|legging/i, "activewear"],
  [/jumpsuit|romper|overall|coverall|playsuit|dungaree/i, "jumpsuits"],
  [/coat|jacket|outerwear|blazer|parka|anorak/i, "coats"],
  [/dress|gown/i, "dresses"],
  [/skirt|skort/i, "skirts"],
  [/pant|trouser|jean|short|culotte|jogger/i, "pants"],
  [/top|shirt|blouse|\btees?\b|tunic|sweater|jumper|pullover|cardigan|hoodie|vest|tank|cami|knitwear/i, "tops"],
];

function art(key: string): GarmentArt {
  return { key, src: `/garments/${key}.svg`, label: ART[key] };
}

/** The illustration for a category; generic for unknown, missing or non-garment categories. */
export function garmentArtFor(category: string | null | undefined): GarmentArt {
  if (category) for (const [pattern, key] of RULES) if (pattern.test(category)) return art(key);
  return art("generic");
}

export const GENERIC_ART = art("generic");
