import type { PoliteFetcher } from "./http";

/** What we know about a library pattern when looking it up. */
export type PatternQuery = {
  name: string;
  designerKey: string;
  patternNumber: string | null;
  audience: "adult" | "kids" | null;
};

/** Values read from a designer's page. Anything the page doesn't state stays null. */
export type ProductDetails = {
  url: string;
  title: string;
  description: string | null;
  /** The site's own category label, kept for review when it doesn't map. */
  categoryRaw: string | null;
  category: string | null;
  audience: "adult" | "kids" | null;
  sizeRange: string | null;
  fabricType: string | null;
  suggestedFabrics: string | null;
  coverUrl: string | null;
  lineDrawingUrl: string | null;
};

export type LookupResult =
  | { kind: "match"; product: ProductDetails }
  /** A similar product from the same designer: the owner confirms it in review. */
  | { kind: "candidate"; url: string; title: string }
  | { kind: "not_found"; detail: string }
  | { kind: "blocked"; detail: string };

export type Enricher = {
  id: string;
  label: string;
  lookup(query: PatternQuery, fetcher: PoliteFetcher): Promise<LookupResult>;
  /** Read a product page the owner confirmed or pasted. */
  fromUrl(url: string, fetcher: PoliteFetcher): Promise<LookupResult>;
};

export function failure(outcome: { reason: string; detail: string }): LookupResult {
  return outcome.reason === "blocked" || outcome.reason === "robots"
    ? { kind: "blocked", detail: outcome.detail }
    : { kind: "not_found", detail: outcome.detail };
}
