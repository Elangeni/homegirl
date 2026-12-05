/**
 * The Big 4 catalog (Simplicity, McCall's, Vogue, Butterick, New Look, Know Me), all on
 * simplicity.com. Products live at /<brand>/<number> (paper) and /<brand>/pd<number> (PDF),
 * and each page carries schema.org product data, so lookup is by key, not search.
 */
import type { PoliteFetcher } from "../http";
import { decodeEntities, htmlToText, mapCategory, sizeRangeFrom } from "../text";
import { failure, type Enricher, type LookupResult, type ProductDetails } from "../types";

const ORIGIN = "https://simplicity.com";

/** Designer key (normalizeKey of the brand) → path segment on simplicity.com. */
export const BIG4_BRANDS: Record<string, string> = {
  simplicity: "simplicity",
  "mccall s": "mccalls",
  "know me": "know-me",
  "new look": "new-look",
  vogue: "vogue-patterns",
  butterick: "butterick",
};

type LdProduct = {
  "@type"?: string | string[];
  name?: string;
  sku?: string;
  productGroupID?: string;
  url?: string;
  description?: string;
  image?: string | (string | { url?: string })[];
  size?: string | string[];
  category?: string | string[];
  audience?: { audienceType?: string | string[] };
  additionalProperty?: { name?: string; value?: string }[];
};

function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1]);
      blocks.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch {
      // Skip malformed blocks; other blocks may still describe the product.
    }
  }
  return blocks;
}

const list = <T,>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** BigCommerce serves any size from its stencil path; ask for a large one. */
export function largeImage(url: string): string {
  return url.replace(/\/stencil\/\d+x\d+\//, "/stencil/1280x1280/");
}

export function parseBig4Page(html: string, url: string): (ProductDetails & { sku: string | null }) | null {
  const product = jsonLdBlocks(html).find((b): b is LdProduct => {
    const types = list((b as LdProduct)["@type"]);
    return types.includes("Product") || types.includes("ProductGroup");
  });
  if (!product) return null;

  const props = product.additionalProperty ?? [];
  const values = (name: string) =>
    props.filter((p) => p.name?.toLowerCase() === name).map((p) => decodeEntities(String(p.value ?? "")).trim()).filter(Boolean);

  const categories = list(product.category).map((c) => c.split(">").pop()!.trim());
  const categoryRaw = categories[0] ?? null;
  const mapped = categories.map(mapCategory).find(Boolean) ?? null;

  const audiences = list(product.audience?.audienceType).map((a) => a.toLowerCase());
  const audience = audiences.some((a) => /kid|child|girl|boy|toddler|infant|baby/.test(a))
    ? "kids"
    : audiences.includes("adult")
      ? "adult"
      : null;

  const fabric = values("fabric construction").map((v) => v.toLowerCase());
  const image = list<string | { url?: string }>(product.image)
    .map((i) => (typeof i === "string" ? i : i?.url))
    .find((i): i is string => Boolean(i));

  return {
    url: product.url ?? url,
    sku: (product.sku ?? product.productGroupID ?? null)?.toString() ?? null,
    title: decodeEntities(product.name ?? ""),
    description: product.description ? htmlToText(product.description) || null : null,
    categoryRaw,
    category: mapped,
    audience,
    sizeRange: sizeRangeFrom(list(product.size)),
    fabricType: fabric.length ? [...new Set(fabric)].join(", ") : null,
    suggestedFabrics: values("suggested fabrics").join(", ") || null,
    coverUrl: image ? largeImage(image) : null,
    // The catalog's back-of-envelope image isn't a clean line drawing; leave it blank.
    lineDrawingUrl: null,
  };
}

async function readPage(url: string, fetcher: PoliteFetcher, expectSku?: string): Promise<LookupResult> {
  const page = await fetcher.text(url);
  if (!page.ok) return failure(page);
  const details = parseBig4Page(page.text, page.url);
  if (!details) return { kind: "not_found", detail: "The page has no product data." };
  if (expectSku && details.sku && details.sku.replace(/^pd/i, "").toLowerCase() !== expectSku.toLowerCase()) {
    return { kind: "not_found", detail: `The page is for ${details.sku}, not ${expectSku}.` };
  }
  const product: ProductDetails = { ...details };
  delete (product as Partial<typeof details>).sku;
  return { kind: "match", product };
}

export const big4: Enricher = {
  id: "big4",
  label: "Big 4 catalog (simplicity.com)",
  async lookup(query, fetcher) {
    const slug = BIG4_BRANDS[query.designerKey];
    if (!slug) return { kind: "not_found", detail: "Not a Big 4 brand." };
    if (!query.patternNumber) return { kind: "not_found", detail: "No pattern number to look up." };
    const number = query.patternNumber.toLowerCase();
    let last: LookupResult = { kind: "not_found", detail: "Not in the catalog." };
    for (const path of [`/${slug}/${number}`, `/${slug}/pd${number}`]) {
      last = await readPage(`${ORIGIN}${path}`, fetcher, query.patternNumber);
      if (last.kind === "match" || last.kind === "blocked") return last;
    }
    return last;
  },
  fromUrl: (url, fetcher) => readPage(url, fetcher),
};
