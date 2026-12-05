import type { CopyFormat } from "../../seed/plan";
import type { InboundMessage } from "../message";

export type ReceiptItem = {
  title: string;
  quantity: number;
  /** The variant line, e.g. "PDF" or "Size B–M / Paper". */
  variant: string | null;
  price: number | null;
  /** Formats stated by the item; null when the receipt doesn't say. */
  formats: CopyFormat[] | null;
  /** true for a pattern, false for something else (fabric, shipping), null when unclear. */
  isPattern: boolean | null;
};

export type Receipt = {
  parser: string;
  /** Shop or designer name as the receipt gives it. */
  seller: string;
  orderNumber: string | null;
  /** YYYY-MM-DD the order was placed (the email date when the body doesn't say). */
  date: string;
  items: ReceiptItem[];
};

export type Classified =
  | { kind: "receipt"; receipt: Receipt }
  | {
      kind: "gmail_forwarding";
      confirmUrl: string | null;
      code: string | null;
      forwarder: string | null;
    }
  | { kind: "unreadable"; reason: string };

/** A known-sender parser: returns null when the message isn't its layout. */
export type Parser = {
  name: string;
  description: string;
  parse(message: InboundMessage): Classified | null;
};
