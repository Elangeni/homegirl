/**
 * WooCommerce stores (Made for Mermaids) publish a public Store API with product
 * names, descriptions, categories and images. Exact name matches fill in silently;
 * a single near match becomes a review suggestion.
 */
import { normalizeKey } from "../../keys";
import type { PoliteFetcher } from "../http";
import { decodeEntities, htmlToText, mapCategory } from "../text";
import { failure, type Enricher, type LookupResult, type PatternQuery, type ProductDetails } from "../types";

export type WooProduct = {
  name: string;
  slug: string;
  permalink: string;
  description?: string;
  categories?: { name: string }[];
  images?: { src: string; name?: string; alt?: string }[];
};

/** "Barbelle Collection: Annika Sporty Jacket" → "Annika Sporty Jacket". */
export function stripCollection(name: string): string {
  return decodeEntities(name).replace(/^.*?\bcollection\s*[:\-–]\s*/i, "").trim();
}

const isBundle = (p: WooProduct) =>
  /bundle/i.test(p.name) || (p.categories ?? []).some((c) => /bundle/i.test(decodeEntities(c.name)));
const isYouth = (name: string) => /^(youth|kids?|girls?|boys?|toddler)\b/i.test(stripCollection(name));

export function toDetails(p: WooProduct): ProductDetails {
  const categories = (p.categories ?? []).map((c) => decodeEntities(c.name));
  const garment = categories.filter((c) => !/adult|youth|kids|knit|woven|bundle|collection|size chart|standards/i.test(c));
  const images = p.images ?? [];
  const isLineDrawing = (i: { src: string; name?: string; alt?: string }) =>
    /line[\s_-]*drawing|technical|tech[\s_-]*flat/i.test(`${i.name ?? ""} ${i.alt ?? ""} ${i.src}`);
  return {
    url: p.permalink,
    title: stripCollection(p.name),
    description: p.description ? htmlToText(p.description) || null : null,
    categoryRaw: garment[0] ?? null,
    category: garment.map(mapCategory).find(Boolean) ?? null,
    audience: categories.some((c) => /youth|kids|child/i.test(c)) || isYouth(p.name)
      ? "kids"
      : categories.some((c) => /adult/i.test(c))
        ? "adult"
        : null,
    sizeRange: null,
    fabricType: [categories.some((c) => /woven/i.test(c)) && "woven", categories.some((c) => /knit/i.test(c)) && "knit"]
      .filter(Boolean)
      .join(", ") || null,
    suggestedFabrics: null,
    coverUrl: images.find((i) => !isLineDrawing(i))?.src ?? null,
    lineDrawingUrl: images.find(isLineDrawing)?.src ?? null,
  };
}

/** Pick the product for a pattern: exact name → match; exactly one near match → candidate. */
export function chooseProduct(query: PatternQuery, products: WooProduct[]): LookupResult {
  const wantsYouth = query.audience === "kids" || /\b(youth|kids?)\b/i.test(query.name);
  const pool = products.filter((p) => !isBundle(p) && isYouth(p.name) === wantsYouth);
  const target = normalizeKey(query.name);
  const exact = pool.filter((p) => normalizeKey(stripCollection(p.name)) === target);
  if (exact.length === 1) return { kind: "match", product: toDetails(exact[0]) };

  const firstWord = target?.split(" ")[0];
  const near = pool.filter((p) => normalizeKey(stripCollection(p.name))?.split(" ")[0] === firstWord);
  if (near.length === 1) return { kind: "candidate", url: near[0].permalink, title: stripCollection(near[0].name) };
  return { kind: "not_found", detail: near.length ? "Several similar products; none matches exactly." : "No product with this name." };
}

export function woocommerce(host: string, label: string): Enricher {
  const api = `https://${host}/wp-json/wc/store/v1/products`;
  return {
    id: `woo:${host}`,
    label,
    async lookup(query, fetcher: PoliteFetcher) {
      const word = stripCollection(query.name).replace(/^kids'?\s+/i, "").split(/[\s,–-]+/)[0];
      const r = await fetcher.json<WooProduct[]>(`${api}?per_page=50&search=${encodeURIComponent(word)}`);
      if (!r.ok) return failure(r);
      return chooseProduct(query, r.json);
    },
    async fromUrl(url, fetcher) {
      const slug = new URL(url).pathname.split("/").filter(Boolean).pop();
      if (!slug) return { kind: "not_found", detail: "That link isn't a product page." };
      const r = await fetcher.json<WooProduct[]>(`${api}?slug=${encodeURIComponent(slug)}`);
      if (!r.ok) return failure(r);
      return r.json[0] ? { kind: "match", product: toDetails(r.json[0]) } : { kind: "not_found", detail: "No such product." };
    },
  };
}
