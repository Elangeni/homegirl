import { describe, expect, it } from "vitest";
import { decodeHeader, looksLikePatternPurchase, parseMessage, splitMbox, takeWholeMessages } from "./mbox";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

const multipart = [
  "From 1234567890@xxx Mon Dec 01 10:00:00 +0000 2025",
  "Message-ID: <Order-4471@Example.com>",
  'From: "Example Pattern Studio" <orders@example.com>',
  "Subject: =?UTF-8?B?" + b64("Your order 4471 — thank you") + "?=",
  "Date: Mon, 01 Dec 2025 10:00:00 +0000",
  'Content-Type: multipart/mixed; boundary="outer"',
  "",
  "--outer",
  'Content-Type: multipart/alternative; boundary="inner"',
  "",
  "--inner",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Maple Dress PDF Pattern =E2=80=93 $14.00=",
  "",
  ">From the studio, thanks!",
  "--inner",
  "Content-Type: text/html; charset=utf-8",
  "Content-Transfer-Encoding: base64",
  "",
  b64("<p>Maple Dress PDF Pattern – $14.00</p>"),
  "--inner--",
  "--outer",
  'Content-Type: application/pdf; name="invoice.pdf"',
  "Content-Disposition: attachment",
  "Content-Transfer-Encoding: base64",
  "",
  "JVBERi0xLjQK",
  "--outer--",
  "",
].join("\n");

const plain = [
  "From 999@xxx Tue Dec 02 10:00:00 +0000 2025",
  "Message-ID: <ship-1@example.net>",
  "From: shop@example.net",
  "Subject: Your pattern order has shipped",
  "Date: Tue, 02 Dec 2025 10:00:00 +0000",
  "",
  "Tracking number inside.",
  "",
].join("\n");

describe("mbox", () => {
  it("splits messages and undoes >From escaping", () => {
    const messages = splitMbox(multipart + plain);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("\nFrom the studio, thanks!");
  });

  it("reads headers, decodes bodies and drops attachments", () => {
    const m = parseMessage(splitMbox(multipart)[0])!;
    expect(m).toMatchObject({
      messageId: "order-4471@example.com",
      from: "orders@example.com",
      fromName: "Example Pattern Studio",
      subject: "Your order 4471 — thank you",
      receivedAt: "2025-12-01T10:00:00.000Z",
      html: "<p>Maple Dress PDF Pattern – $14.00</p>",
    });
    expect(m.text).toContain("Maple Dress PDF Pattern – $14.00");
    expect(JSON.stringify(m)).not.toContain("JVBERi0");
  });

  it("skips messages without a Message-ID", () => {
    expect(parseMessage("From: a@example.com\nSubject: hi\n\nbody")).toBeNull();
  });

  it("chooses emails the way the Gmail filter does", () => {
    const [receipt, shipping] = splitMbox(multipart + plain).map((r) => parseMessage(r)!);
    expect(looksLikePatternPurchase(receipt)).toBe(true);
    expect(looksLikePatternPurchase(shipping)).toBe(false);
  });

  it("keeps an unfinished message for the next chunk", () => {
    const whole = multipart + plain;
    const cut = whole.length - 20;
    const first = takeWholeMessages(whole.slice(0, cut));
    expect(first.messages).toHaveLength(1);
    expect(splitMbox(first.rest + whole.slice(cut))).toHaveLength(1);
  });

  it("decodes Q-encoded headers", () => {
    expect(decodeHeader("=?iso-8859-1?Q?Caf=E9_order?=")).toBe("Café order");
  });
});
