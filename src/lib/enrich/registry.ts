import { big4, BIG4_BRANDS } from "./adapters/big4";
import { shopify } from "./adapters/shopify";
import { woocommerce } from "./adapters/woocommerce";
import type { Enricher } from "./types";

/**
 * Which enricher knows each designer, keyed by normalizeKey(designer name).
 * Order is the backfill order: the spec's top six sewing designers first.
 */
export const ENRICHERS: [designerKey: string, enricher: Enricher][] = [
  ["closet core patterns", shopify("closetcorepatterns.com", "Closet Core Patterns (Shopify)")],
  ["simplicity", big4],
  ["mccall s", big4],
  ["friday pattern company", shopify("fridaypatterncompany.com", "Friday Pattern Company (Shopify)")],
  ["helen s closet", shopify("helensclosetpatterns.com", "Helen's Closet (Shopify)")],
  ["made for mermaids", woocommerce("www.madeformermaids.com", "Made for Mermaids (WooCommerce)")],
  ...Object.keys(BIG4_BRANDS)
    .filter((k) => k !== "simplicity" && k !== "mccall s")
    .map((k): [string, Enricher] => [k, big4]),
];

const byDesigner = new Map(ENRICHERS);

export function enricherFor(designerKey: string): Enricher | null {
  return byDesigner.get(designerKey) ?? null;
}

export function enricherForUrl(url: string): Enricher | null {
  const host = new URL(url).host.replace(/^www\./, "");
  if (host === "simplicity.com") return big4;
  return ENRICHERS.map(([, e]) => e).find((e) => e.id.endsWith(`:${host}`) || e.id.endsWith(`:www.${host}`)) ?? null;
}
