import type { InboundMessage } from "../message";
import { gmailForwarding } from "./gmail";
import { shopify } from "./shopify";
import { purchaseUpdates } from "./updates";
import type { Classified, Parser } from "./types";

/** Known-sender parsers, tried in order. Add a parser with a fixture that proves it. */
export const PARSERS: Parser[] = [gmailForwarding, purchaseUpdates, shopify];

/** Bump when parsers change, so emails that couldn't be read are tried again. */
export const PARSER_VERSION = 2;

export function classify(message: InboundMessage): Classified {
  for (const parser of PARSERS) {
    const result = parser.parse(message);
    if (result) return result;
  }
  return {
    kind: "unreadable",
    reason: "No parser recognizes this layout yet.",
  };
}
