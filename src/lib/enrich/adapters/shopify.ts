/**
 * Shopify stores publish product data as JSON: /search/suggest.json to find a product,
 * /products/<handle>.json for its details and images. Some stores refuse automated
 * requests; that's reported as blocked, never worked around.
 */
import { normalizeKey } from "../../keys";
import type { PoliteFetcher } from "../http";
import { decodeEntities, htmlToText, mapCategory } from "../text";
import { failure, type Enricher, type LookupResult, type ProductDetails } from "../types";

type SuggestResponse = { resources?: { results?: { products?: { title: string; handle: string; url: string }[] } } };
export type ShopifyProduct = {
  title: string;
  handle: string;
  body_html?: string;
  product_type?: string;
  tags?: string | string[];
  images?: { src: string; alt?: string | null }[];
};

export function shopifyDetails(origin: string, p: ShopifyProduct): ProductDetails {
  const images = p.images ?? [];
  const isLineDrawing = (i: { src: string; alt?: string | null }) =>
    /line[\s_-]*drawing|technical|tech[\s_-]*flat|flat[\s_-]*sketch/i.test(`${i.alt ?? ""} ${i.src.split("?")[0]}`);
  const tags = (Array.isArray(p.tags) ? p.tags : (p.tags ?? "").split(",")).map((t) => t.trim());
  const labels = [...tags, p.product_type ?? ""];
  const fabric = [labels.some((t) => /^wovens?$/i.test(t)) && "woven", labels.some((t) => /^knits?$/i.test(t)) && "knit"].filter(Boolean);
  return {
    url: `${origin}/products/${p.handle}`,
    title: decodeEntities(p.title),
    description: p.body_html ? htmlToText(p.body_html) || null : null,
    categoryRaw: p.product_type || null,
    // Only when the product type and tags agree on one category.
    category: (() => {
      const found = new Set(labels.map(mapCategory).filter(Boolean));
      return found.size === 1 ? [...found][0] : null;
    })(),
    audience: null,
    sizeRange: null,
    fabricType: fabric.join(", ") || null,
    suggestedFabrics: null,
    coverUrl: images.find((i) => !isLineDrawing(i))?.src ?? null,
    lineDrawingUrl: images.find(isLineDrawing)?.src ?? null,
  };
}

/** "Arum Dress Pattern", "Sigourney Jumpsuit - Crew Pattern" → "arum dress", "sigourney jumpsuit". */
export function productKey(title: string): string | null {
  return normalizeKey(decodeEntities(title).replace(/[\s.]+$/, "").replace(/\s*[-–—|:]?\s*(crew\s+)?(pdf\s+)?(sewing\s+)?pattern$/i, ""));
}

/** Pick a product: exact name → match (preferring the regular listing over a Crew one); one near match → candidate. */
export function chooseShopifyProduct<T extends { title: string }>(name: string, products: T[]): { exact?: T; near?: T } {
  const target = normalizeKey(name);
  const exact = products.filter((p) => productKey(p.title) === target);
  if (exact.length) {
    const regular = exact.filter((p) => !/crew/i.test(p.title));
    if (regular.length === 1) return { exact: regular[0] };
    if (exact.length === 1) return { exact: exact[0] };
  }
  const first = target?.split(" ")[0];
  const near = products.filter((p) => productKey(p.title)?.split(" ")[0] === first);
  return near.length === 1 ? { near: near[0] } : {};
}

async function product(origin: string, handle: string, fetcher: PoliteFetcher): Promise<LookupResult> {
  const r = await fetcher.json<{ product: ShopifyProduct }>(`${origin}/products/${encodeURIComponent(handle)}.json`);
  if (!r.ok) return failure(r);
  return { kind: "match", product: shopifyDetails(origin, r.json.product) };
}

export function shopify(host: string, label: string): Enricher {
  const origin = `https://${host}`;
  return {
    id: `shopify:${host}`,
    label,
    async lookup(query, fetcher) {
      // Store search sometimes misses a full title; retry with the pattern's own name (first word).
      const terms = [query.name, query.name.split(/[\s,–-]+/)[0]].filter((t, i, all) => t && all.indexOf(t) === i);
      let found: ReturnType<typeof chooseShopifyProduct<{ title: string; handle: string }>> = {};
      for (const term of terms) {
        const r = await fetcher.json<SuggestResponse>(
          `${origin}/search/suggest.json?q=${encodeURIComponent(term)}&resources[type]=product&resources[limit]=10`,
        );
        if (!r.ok) return failure(r);
        found = chooseShopifyProduct(query.name, r.json.resources?.results?.products ?? []);
        if (found.exact || found.near) break;
      }
      const { exact, near } = found;
      if (exact) return product(origin, exact.handle, fetcher);
      if (near) return { kind: "candidate", url: `${origin}/products/${near.handle}`, title: decodeEntities(near.title) };
      return { kind: "not_found", detail: "No product with this name." };
    },
    fromUrl(url, fetcher) {
      const handle = new URL(url).pathname.match(/\/products\/([^/]+)/)?.[1];
      return handle ? product(origin, handle, fetcher) : Promise.resolve({ kind: "not_found", detail: "That link isn't a product page." });
    },
  };
}
