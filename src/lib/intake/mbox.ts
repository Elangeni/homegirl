/**
 * Reads a Google Takeout mailbox (.mbox) into the same InboundMessage shape live intake
 * keeps. Runs in the browser (the file never leaves the laptop whole) and in tests.
 * Only the text and HTML bodies are kept; attachments are dropped unread.
 */
import { messageKey, parseFrom, type InboundMessage } from "./message";

type Part = { headers: Map<string, string>; body: string };

/** Splits mbox text into raw messages. "From " at the start of a line begins each one. */
export function splitMbox(text: string): string[] {
  const out: string[] = [];
  const normalized = text.replace(/\r\n/g, "\n");
  const starts = [...normalized.matchAll(/^From [^\n]*\n/gm)];
  starts.forEach((m, i) => {
    const begin = m.index! + m[0].length;
    const end = i + 1 < starts.length ? starts[i + 1].index! : normalized.length;
    // mboxrd escapes body lines that start with "From " as ">From ".
    out.push(normalized.slice(begin, end).replace(/^>(>*From )/gm, "$1"));
  });
  return out;
}

/**
 * Splits a growing buffer into whole messages, keeping the unfinished tail. Lets the
 * browser read a large file in chunks instead of all at once.
 */
export function takeWholeMessages(buffer: string): { messages: string[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const starts = [...normalized.matchAll(/^From [^\n]*\n/gm)];
  if (starts.length < 2) return { messages: [], rest: normalized };
  const last = starts[starts.length - 1].index!;
  return { messages: splitMbox(normalized.slice(0, last)), rest: normalized.slice(last) };
}

function parseHeaders(block: string): Map<string, string> {
  const headers = new Map<string, string>();
  const unfolded = block.replace(/\n[ \t]+/g, " ");
  for (const line of unfolded.split("\n")) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!headers.has(name)) headers.set(name, line.slice(colon + 1).trim());
  }
  return headers;
}

function splitPart(raw: string): Part {
  const gap = raw.indexOf("\n\n");
  return gap < 0 ? { headers: parseHeaders(raw), body: "" } : { headers: parseHeaders(raw.slice(0, gap)), body: raw.slice(gap + 2) };
}

function param(header: string | undefined, name: string): string | null {
  const m = header?.match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i"));
  return m ? (m[1] ?? m[2]) : null;
}

function bytesOf(binary: string): Uint8Array {
  return Uint8Array.from(binary, (c) => c.charCodeAt(0) & 0xff);
}

function decodeCharset(bytes: Uint8Array, charset: string | null): string {
  try {
    return new TextDecoder((charset ?? "utf-8").toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function quotedPrintable(body: string): string {
  return body.replace(/=\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** A body as text: transfer encoding undone, then its charset decoded. */
function decodeBody(part: Part): string {
  const encoding = (part.headers.get("content-transfer-encoding") ?? "").toLowerCase();
  const charset = param(part.headers.get("content-type"), "charset");
  let binary: string;
  if (encoding === "base64") {
    try {
      binary = atob(part.body.replace(/[^A-Za-z0-9+/=]/g, ""));
    } catch {
      return "";
    }
  } else if (encoding === "quoted-printable") {
    binary = quotedPrintable(part.body);
  } else {
    return part.body; // 7bit/8bit: the file was read as UTF-8 already
  }
  return decodeCharset(bytesOf(binary), charset);
}

/** Decodes =?charset?B|Q?…?= words in a header. */
export function decodeHeader(value: string | undefined): string {
  if (!value) return "";
  return value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, charset: string, kind: string, text: string) => {
      try {
        const binary = kind.toUpperCase() === "B" ? atob(text) : quotedPrintable(text.replace(/_/g, " "));
        return decodeCharset(bytesOf(binary), charset);
      } catch {
        return text;
      }
    });
}

/** The first text/plain and text/html bodies, depth first, skipping attachments. */
function bodies(part: Part, found: { text: string | null; html: string | null }, depth = 0) {
  if (depth > 8) return;
  const type = (part.headers.get("content-type") ?? "text/plain").toLowerCase();
  const disposition = (part.headers.get("content-disposition") ?? "").toLowerCase();
  if (type.startsWith("multipart/")) {
    const boundary = param(part.headers.get("content-type"), "boundary");
    if (!boundary) return;
    const pieces = part.body.split(new RegExp(`^--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?[ \\t]*$`, "m"));
    for (const piece of pieces.slice(1)) {
      const trimmed = piece.replace(/^\n/, "");
      if (trimmed.trim()) bodies(splitPart(trimmed), found, depth + 1);
    }
    return;
  }
  if (disposition.startsWith("attachment")) return;
  if (type.startsWith("text/html") && found.html == null) found.html = decodeBody(part);
  else if (type.startsWith("text/plain") && found.text == null) found.text = decodeBody(part);
}

/** One raw message as Homegirl keeps it, or null without a Message-ID (nothing to key it on). */
export function parseMessage(raw: string): InboundMessage | null {
  const part = splitPart(raw);
  const messageId = messageKey(part.headers.get("message-id"));
  if (!messageId) return null;
  const from = parseFrom(decodeHeader(part.headers.get("from")));
  const date = new Date(part.headers.get("date") ?? "");
  const found = { text: null as string | null, html: null as string | null };
  bodies(part, found);
  return {
    messageId,
    from: from.address ?? "",
    fromName: from.name,
    subject: decodeHeader(part.headers.get("subject")),
    receivedAt: Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString(),
    text: found.text,
    html: found.html,
  };
}

const PATTERN_WORDS = /\b(patterns?|ravelry|pdf download|digital download)\b/i;
const PURCHASE_WORDS = /\b(order|receipt|purchase|invoice)\b/i;
const SHIPPING_WORDS = /\b(shipped|delivered|out for delivery|tracking)\b/i;

/** The same test as the Gmail filter in docs/setup.md, so history is chosen like new mail. */
export function looksLikePatternPurchase(m: InboundMessage): boolean {
  const words = `${m.subject}\n${m.text ?? ""}\n${(m.html ?? "").replace(/<[^>]+>/g, " ")}`;
  return PATTERN_WORDS.test(words) && PURCHASE_WORDS.test(words) && !SHIPPING_WORDS.test(words);
}
