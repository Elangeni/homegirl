/**
 * Gmail's forwarding confirmation, sent when the forwarding address is first added.
 * Homegirl shows the confirmation link on the Sources page, so it never reaches you
 * as an email you have to find.
 */
import { htmlText } from "../html";
import type { InboundMessage } from "../message";
import type { Classified, Parser } from "./types";

function parse(message: InboundMessage): Classified | null {
  if (message.from !== "forwarding-noreply@google.com") return null;
  const body = message.text ?? htmlText(message.html ?? "");
  const confirmUrl = body.match(/https:\/\/mail(?:-settings)?\.google\.com\/mail\/[^\s"<>)]+/)?.[0] ?? null;
  const code = body.match(/confirmation code:\s*(\d{6,})/i)?.[1] ?? message.subject.match(/\(#(\d{6,})\)/)?.[1] ?? null;
  const forwarder = message.subject.match(/receive mail from\s+(\S+@\S+)/i)?.[1] ?? null;
  return { kind: "gmail_forwarding", confirmUrl, code, forwarder };
}

export const gmailForwarding: Parser = {
  name: "gmail-forwarding",
  description: "Gmail forwarding confirmations",
  parse,
};
