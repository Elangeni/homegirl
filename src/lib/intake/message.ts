/**
 * An inbound email as Homegirl keeps it: the parts parsers need, nothing more.
 * Stored privately (Supabase storage) as JSON; never committed. Fixtures in
 * fixtures/receipts/ use this same shape, after sanitizing.
 */
export type InboundMessage = {
  /** Message-ID without angle brackets, lowercased: the source's key. */
  messageId: string;
  /** Bare sender address, lowercased. */
  from: string;
  /** Display name from the From header, e.g. a shop's name. */
  fromName: string | null;
  subject: string;
  /** ISO timestamp the email was received. */
  receivedAt: string;
  text: string | null;
  html: string | null;
};

/** Normalizes a Message-ID header value into a stable key. */
export function messageKey(value: string | null | undefined): string | null {
  const key = (value ?? "").trim().replace(/^<|>$/g, "").trim().toLowerCase();
  return key || null;
}

/** Splits a From header like `"Shop Name" <store@example.com>` into name and address. */
export function parseFrom(header: string | null | undefined): {
  name: string | null;
  address: string | null;
} {
  const value = (header ?? "").trim();
  const angle = value.match(/^(.*?)<([^>]+)>\s*$/);
  if (angle) {
    const name = angle[1]
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .trim();
    return { name: name || null, address: angle[2].trim().toLowerCase() };
  }
  return {
    name: null,
    address: value.includes("@") ? value.toLowerCase() : null,
  };
}
