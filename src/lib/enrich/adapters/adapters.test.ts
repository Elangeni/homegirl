import { describe, expect, it } from "vitest";
import { PoliteFetcher } from "../http";
import { mapCategory, sizeRangeFrom, htmlToText, normalizeUrl } from "../text";
import { big4, largeImage, parseBig4Page } from "./big4";
import { chooseShopifyProduct, productKey, shopify, shopifyDetails } from "./shopify";
import { chooseProduct, stripCollection, type WooProduct } from "./woocommerce";

// A trimmed product page in the shape simplicity.com serves (public catalog data).
const BIG4_PAGE = `<html><head>
<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[]}</script>
<script type="application/ld+json">{"@context":"https://schema.org/","@type":"ProductGroup","name":"S9946","sku":"S9946",
"url":"https://simplicity.com/simplicity/s9946","description":"Deep V-neck or scoop neckline dresses have lined bodice &amp; side seam pockets.",
"image":"https://cdn11.bigcommerce.com/s-x/images/stencil/276x379/products/1/2/S9946_Front.jpg?c=1",
"size":["18-20-22-24-26","8-10-12-14-16"],"category":["Sewing Patterns > Apparel > Women > Dresses"],
"audience":{"@type":"PeopleAudience","audienceType":["Adult"]},
"additionalProperty":[{"name":"Fabric construction","value":"Woven"},{"name":"Suggested fabrics","value":"Chambray"},{"name":"Suggested fabrics","value":"Linen"}]}</script>
</head></html>`;

describe("text helpers", () => {
  it("maps designer categories onto the library's categories", () => {
    expect(mapCategory("Dresses")).toBe("Dresses");
    expect(mapCategory("Crops, Tops, Tunics & Peplums")).toBe("Tops");
    expect(mapCategory("Jumpsuits & Rompers")).toBe("Jumpsuits & sets");
    expect(mapCategory("Coats & Jackets")).toBe("Outerwear");
    expect(mapCategory("Sports Bras")).toBe("Activewear");
    expect(mapCategory("Bralettes")).toBe("Intimates & sleepwear");
    expect(mapCategory("Costumes")).toBeNull();
    expect(mapCategory("Pants, shorts & Skirts")).toBeNull(); // fits two categories: don't pick one
  });
  it("summarizes size groups without inventing sizes", () => {
    expect(sizeRangeFrom(["18-20-22-24-26", "8-10-12-14-16"])).toBe("8–26");
    expect(sizeRangeFrom(["XS-S-M", "L-XL-XXL"])).toBe("XS–XXL");
    expect(sizeRangeFrom(["10-12-14-16-18", "20W-22W-24W-26W-28W", "30W-32W-34W-36W-38W"])).toBe("10–18, 20W–38W");
    expect(sizeRangeFrom(["A5 (6-8-10-12-14)"])).toBe("A5 (6-8-10-12-14)");
    expect(sizeRangeFrom([])).toBeNull();
  });
  it("keeps page text as written", () => {
    expect(htmlToText("<p>Fitted &amp; lined.</p><ul><li>Pockets</li></ul>")).toBe("Fitted & lined.\n• Pockets");
    expect(normalizeUrl("https://WWW.Shop.com/products/a/?x=1#y")).toBe("https://www.shop.com/products/a");
  });
});

describe("Big 4 catalog", () => {
  it("reads schema.org product data", () => {
    expect(parseBig4Page(BIG4_PAGE, "https://simplicity.com/simplicity/s9946")).toEqual({
      url: "https://simplicity.com/simplicity/s9946",
      sku: "S9946",
      title: "S9946",
      description: "Deep V-neck or scoop neckline dresses have lined bodice & side seam pockets.",
      categoryRaw: "Dresses",
      category: "Dresses",
      audience: "adult",
      sizeRange: "8–26",
      fabricType: "woven",
      suggestedFabrics: "Chambray, Linen",
      coverUrl: "https://cdn11.bigcommerce.com/s-x/images/stencil/1280x1280/products/1/2/S9946_Front.jpg?c=1",
      lineDrawingUrl: null,
    });
    expect(largeImage("https://x/stencil/123x169/p.jpg")).toBe("https://x/stencil/1280x1280/p.jpg");
  });

  it("looks up by number, trying the PDF page second, and respects refusals", async () => {
    const seen: string[] = [];
    const fake = (status: Record<string, number>) =>
      (async (input: string | URL | Request) => {
        const url = String(input);
        seen.push(url);
        if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /search.php", { status: 200 });
        const code = status[new URL(url).pathname] ?? 404;
        return new Response(code === 200 ? BIG4_PAGE : "", { status: code });
      }) as typeof fetch;

    const found = await big4.lookup(
      { name: "S9946", designerKey: "simplicity", patternNumber: "S9946", audience: null },
      new PoliteFetcher(fake({ "/simplicity/pds9946": 200 }), 0),
    );
    expect(found.kind).toBe("match");
    expect(seen.filter((u) => !u.endsWith("robots.txt"))).toEqual([
      "https://simplicity.com/simplicity/s9946",
      "https://simplicity.com/simplicity/pds9946",
    ]);

    const refused = await big4.lookup(
      { name: "S9946", designerKey: "simplicity", patternNumber: "S9946", audience: null },
      new PoliteFetcher(fake({ "/simplicity/s9946": 403 }), 0),
    );
    expect(refused.kind).toBe("blocked");

    const noNumber = await big4.lookup(
      { name: "Wrap Dress", designerKey: "simplicity", patternNumber: null, audience: null },
      new PoliteFetcher(fake({}), 0),
    );
    expect(noNumber.kind).toBe("not_found");
  });
});

describe("WooCommerce (Made for Mermaids)", () => {
  const p = (name: string, cats: string[] = ["Adult Patterns"], images: string[] = []): WooProduct => ({
    name,
    slug: name.toLowerCase().replace(/\W+/g, "-"),
    permalink: `https://shop.example/product/${name.toLowerCase().replace(/\W+/g, "-")}/`,
    categories: cats.map((name) => ({ name })),
    images: images.map((src) => ({ src, name: src.split("/").pop()!.replace(/\.\w+$/, "") })),
  });
  const products = [
    p("BUNDLE: Adult &#038; Youth Annika", ["Bundles"]),
    p("Barbelle Collection: Annika Sporty Jacket", ["Adult Patterns", "Knit Patterns", "Coats &amp; Jackets"], [
      "https://shop.example/u/Annika.png",
      "https://shop.example/u/Annika-Line-Drawing-smaller.png",
    ]),
    p("Barbelle Collection: Youth Annika Sporty Jacket", ["Youth Patterns"]),
    p("Carissa Knit Corset Crop, Top, Mini, Dress, Midi & Maxi"),
  ];

  it("strips collection prefixes", () => {
    expect(stripCollection("Resort Collection- Aaronica Crossback Dress")).toBe("Aaronica Crossback Dress");
  });
  it("matches exact names, skipping bundles and youth versions", () => {
    const r = chooseProduct({ name: "Annika Sporty Jacket", designerKey: "made for mermaids", patternNumber: null, audience: null }, products);
    expect(r).toMatchObject({
      kind: "match",
      product: {
        title: "Annika Sporty Jacket",
        category: "Outerwear",
        audience: "adult",
        fabricType: "knit",
        coverUrl: "https://shop.example/u/Annika.png",
        lineDrawingUrl: "https://shop.example/u/Annika-Line-Drawing-smaller.png",
      },
    });
  });
  it("suggests a single near match for review instead of filling it in", () => {
    const r = chooseProduct({ name: "Carissa Knit Corset Crop, Top & Dress", designerKey: "x", patternNumber: null, audience: null }, products);
    expect(r).toMatchObject({ kind: "candidate", title: "Carissa Knit Corset Crop, Top, Mini, Dress, Midi & Maxi" });
  });
  it("finds nothing rather than guessing", () => {
    expect(chooseProduct({ name: "Wrenley Top", designerKey: "x", patternNumber: null, audience: null }, products).kind).toBe("not_found");
  });
});

describe("Shopify", () => {
  it("reads product JSON and spots line drawings by alt text or filename", () => {
    const d = shopifyDetails("https://shop.example", {
      title: "Rika Pants",
      handle: "rika-pants",
      body_html: "<p>High-waisted pants.</p>",
      product_type: "Pants",
      tags: "woven, pdf",
      images: [
        { src: "https://cdn.example/rika-cover.jpg?v=1", alt: "Rika Pants in linen" },
        { src: "https://cdn.example/rika-flat.jpg?v=1", alt: "Technical drawing" },
      ],
    });
    expect(d).toMatchObject({
      url: "https://shop.example/products/rika-pants",
      description: "High-waisted pants.",
      category: "Pants & shorts",
      fabricType: "woven",
      coverUrl: "https://cdn.example/rika-cover.jpg?v=1",
      lineDrawingUrl: "https://cdn.example/rika-flat.jpg?v=1",
    });
  });

  it("ignores 'Pattern' suffixes and prefers the regular listing over a Crew one", () => {
    expect(productKey("Arum Dress Pattern")).toBe("arum dress");
    expect(productKey("Sigourney Jumpsuit - Crew Pattern")).toBe("sigourney jumpsuit");
    expect(productKey("Marble Shell Top - Crew Pattern.")).toBe("marble shell top");
    expect(productKey("Twin Lakes Two Piece - PDF Pattern")).toBe("twin lakes two piece");
    const products = [{ title: "Sigourney Jumpsuit - Crew Pattern" }, { title: "Sigourney Jumpsuit Pattern" }, { title: "Sigourney Kit" }];
    expect(chooseShopifyProduct("Sigourney Jumpsuit", products).exact?.title).toBe("Sigourney Jumpsuit Pattern");
    expect(chooseShopifyProduct("Quartz Dress", [{ title: "Quartz Dress - Crew Pattern" }]).exact?.title).toBe("Quartz Dress - Crew Pattern");
    expect(chooseShopifyProduct("Sage Skirt", [{ title: "Sage Shirtdress" }]).near?.title).toBe("Sage Shirtdress");
  });

  it("leaves the category blank when tags disagree", () => {
    expect(shopifyDetails("https://s", { title: "Slate Skirt", handle: "s", product_type: "Crew Pattern", tags: "skirt, pants" }).category).toBeNull();
    expect(shopifyDetails("https://s", { title: "Slate Skirt", handle: "s", product_type: "Crew Pattern", tags: "skirt, woven" }).category).toBe("Skirts");
  });

  it("reads Wovens/Knits product types as fabric", () => {
    expect(shopifyDetails("https://s", { title: "Cameron Button Up", handle: "c", product_type: "Wovens" }).fabricType).toBe("woven");
  });

  it("reports a store that refuses automated requests as blocked", async () => {
    const refusing = (async () => new Response("", { status: 403 })) as typeof fetch;
    const r = await shopify("shop.example", "Shop").lookup(
      { name: "Rika Pants", designerKey: "x", patternNumber: null, audience: null },
      new PoliteFetcher(refusing, 0),
    );
    expect(r.kind).toBe("blocked");
  });
});
