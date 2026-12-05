/**
 * Shopify's default "Order confirmation" email, which most indie pattern shops send.
 * Line items sit in elements classed order-list__item-title ("Name × 1"),
 * order-list__item-variant and order-list__item-price. The shop's name is the
 * From display name; the order number is in the subject ("Order #1234 confirmed").
 */
import { byClass, htmlText } from "../html";
import type { InboundMessage } from "../message";
import { formatsFrom, money, patternLikelihood } from "./items";
import type { Classified, Parser, ReceiptItem } from "./types";

const TITLE_CLASS = "order-list__item-title";

function parse(message: InboundMessage): Classified | null {
  const html = message.html ?? "";
  if (!html.includes(TITLE_CLASS)) return null;
  const seller = message.fromName?.trim();
  if (!seller)
    return {
      kind: "unreadable",
      reason: "A Shopify receipt without a shop name in the From header.",
    };

  // Each item runs from one title to the next.
  const starts: number[] = [];
  const marker = new RegExp(`class="[^"]*\\b${TITLE_CLASS}\\b`, "g");
  for (let m; (m = marker.exec(html));) starts.push(m.index);
  const items: ReceiptItem[] = [];
  starts.forEach((start, i) => {
    const segment = html.slice(html.lastIndexOf("<", start), starts[i + 1] ?? html.length);
    const titleText = htmlText(byClass(segment, TITLE_CLASS)[0] ?? "");
    const match = titleText.match(/^(.*?)\s*[×x]\s*(\d+)\s*$/);
    const title = (match ? match[1] : titleText).trim();
    if (!title) return;
    const variantText = htmlText(byClass(segment, "order-list__item-variant")[0] ?? "") || null;
    const priceText = htmlText(byClass(segment, "order-list__item-price")[0] ?? "");
    items.push({
      title,
      quantity: match ? Number(match[2]) : 1,
      variant: variantText,
      price: money(priceText),
      formats: formatsFrom(title, variantText),
      isPattern: patternLikelihood(title, variantText),
    });
  });
  if (!items.length)
    return {
      kind: "unreadable",
      reason: "A Shopify receipt with no line items I could read.",
    };

  const orderNumber =
    (message.subject.match(/order\s*#?\s*([A-Z0-9-]+)/i) ?? htmlText(html).match(/order\s*#\s*([A-Z0-9-]+)/i))?.[1] ??
    null;
  return {
    kind: "receipt",
    receipt: {
      parser: "shopify",
      seller,
      orderNumber,
      date: message.receivedAt.slice(0, 10),
      items,
    },
  };
}

export const shopify: Parser = {
  name: "shopify",
  description: "Shopify order confirmations (most indie pattern shops)",
  parse,
};
