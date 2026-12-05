import { describe, expect, it } from "vitest";
import { findSecrets, sanitizeFixture } from "./sanitize";

// Fake secrets are assembled at runtime so this file never contains them
// literally (the repository secret scan would rightly flag them).
const at = "@";
const fakeKey = ["sk", "ant", "api03", "abcdefghijklmnop"].join("-");
const fakeDownload = ["https://downloads.example-cdn.com/d/Ab3kD9fQ2xLmP7rT1vW8yZ0", "expires=1767225600&signature=9f8e7d"].join("?");
const fakeSignedUrl = ["https://bucket.s3.amazonaws.com/a.pdf", "X-Amz-Signature=abc123"].join("?");
const fakeJwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"].join(".");

// A made-up receipt in the shape of a Shopify order email.
const receipt = `From: Cashmerette <store+12345${at}cashmerette.com>
To: Jane Q. Shopper <jane.shopper${at}gmail.com>
Subject: Order #CM10482 confirmed

Hi Jane Q. Shopper,
Thanks for your purchase! Order number: CM10482

Canton Moto Jacket (PDF) x 1   $16.00
https://www.cashmerette.com/products/canton-moto-jacket?variant=4455&utm_source=email
Download your files: ${fakeDownload}
Track: https://shop.app/track/AbCdEf123456GhIjKl7890MnOp

Shipping to: 42 Larkspur Lane, Springfield
Questions? Call 555-201-3344.
`;

const personal = ["Jane Q. Shopper", "Jane", "42 Larkspur Lane, Springfield"];

describe("sanitizeFixture", () => {
  const out = sanitizeFixture(receipt, { personal });

  it("removes names and addresses the owner supplies, longest first", () => {
    expect(out).not.toMatch(/Jane|Shopper|Larkspur/);
    expect(out).toContain("Hi [REDACTED],");
  });

  it("replaces email addresses with stable placeholders", () => {
    expect(out).not.toMatch(/gmail\.com|store\+12345/);
    expect(out).toContain("From: Cashmerette <person1@example.com>");
    expect(out).toContain("<person2@example.com>");
  });

  it("replaces order numbers but keeps the surrounding layout", () => {
    expect(out).not.toContain("CM10482");
    expect(out).toContain("Subject: Order #ORDER-000000 confirmed");
    expect(out).toContain("Order number: ORDER-000000");
  });

  it("keeps product links, drops their query strings", () => {
    expect(out).toContain("https://www.cashmerette.com/products/canton-moto-jacket\n");
    expect(out).not.toContain("variant=4455");
  });

  it("redacts download and tracking links", () => {
    expect(out).toContain("https://downloads.example-cdn.com/[LINK]");
    expect(out).toContain("https://shop.app/[LINK]");
    expect(out).not.toMatch(/signature|Ab3kD9|AbCdEf/);
  });

  it("redacts phone numbers and keeps line items", () => {
    expect(out).toContain("Call [PHONE].");
    expect(out).toContain("Canton Moto Jacket (PDF) x 1   $16.00");
  });

  it("leaves nothing the secret scanner would flag", () => {
    expect(findSecrets(out)).toEqual([]);
  });

  it("is idempotent", () => {
    expect(sanitizeFixture(out, { personal })).toBe(out);
  });
});

describe("findSecrets", () => {
  it("flags real addresses, signed URLs and keys", () => {
    const kinds = findSecrets(
      [
        `contact: someone${at}gmail.com`,
        fakeSignedUrl,
        `ANTHROPIC_API_KEY=${fakeKey}`,
        `token ${fakeJwt}`,
      ].join("\n"),
    ).map((f) => f.kind);
    expect(kinds).toEqual(["email address", "signed URL", "Anthropic API key", "JWT"]);
  });

  it("allows placeholders, attribution addresses and package specifiers", () => {
    expect(
      findSecrets(
        [
          "person1@example.com",
          "Co-Authored-By: Claude <noreply@anthropic.com>",
          '"@supabase/ssr": "^0.12.7"',
          "npx create-next-app@16.5.0",
          "logo@2x.png",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("reports line numbers", () => {
    expect(findSecrets(`ok\nme${at}gmail.com`)[0]).toMatchObject({ line: 2 });
  });
});
