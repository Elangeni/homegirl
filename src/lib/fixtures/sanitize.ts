/**
 * Receipt fixture sanitizer and secret detector.
 *
 * A receipt that fails to parse becomes a test fixture only after this runs:
 * names, addresses, email addresses, order numbers, download links and tracking
 * tokens are replaced with placeholders while the layout is kept, so a parser
 * can still be written against it.
 *
 * Names and street addresses can't be detected reliably by pattern, so the
 * caller passes the owner's personal strings (see scripts/sanitize-fixture.ts).
 *
 * This file is dependency-free so Node can run it directly from scripts.
 */

export type SanitizeOptions = {
  /** Exact personal strings to remove: names, address lines, phone numbers. */
  personal?: string[];
};

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_PATTERN = /https?:\/\/[^\s"'<>()]+/gi;
const ORDER_NUMBER =
  /\b(order|invoice|receipt|confirmation|transaction)(\s*(?:number|no\.?|id|#)?\s*[:#]?\s*#?)([A-Z0-9][A-Z0-9-]{2,})/gi;
const PHONE = /(?<![\w-])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w-])/g;
// Long opaque runs: tracking IDs, download tokens, session keys.
const OPAQUE_TOKEN = /\b(?=[A-Za-z0-9_-]{24,}\b)(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}\b/g;
const SENSITIVE_PATH = /download|track|click|redirect|unsubscribe|account|orders?|order_status|invoice|token|auth|login|verify|\/d\//i;
const RANDOM_SEGMENT = /^(?=.*\d)(?=.*[a-z])[a-z0-9_-]{16,}$/i;

const SAFE_EMAIL_DOMAINS = /@(?:example\.(?:com|org|net)|placeholder\.invalid)$/i;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeUrl(raw: string): string {
  // Trailing punctuation usually belongs to the sentence, not the URL.
  const trailing = raw.match(/[.,;:!?]+$/)?.[0] ?? "";
  const value = trailing ? raw.slice(0, -trailing.length) : raw;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "https://redacted.invalid/[LINK]" + trailing;
  }

  const segments = url.pathname.split("/").filter(Boolean);
  const sensitive = SENSITIVE_PATH.test(url.pathname) || segments.some((s) => RANDOM_SEGMENT.test(s));
  // Query strings and fragments are where signed URLs and tokens live: always drop them.
  const path = sensitive ? "/[LINK]" : url.pathname;
  return `${url.protocol}//${url.host}${path}${trailing}`;
}

export function sanitizeFixture(text: string, options: SanitizeOptions = {}): string {
  let out = text;

  // 1. Links: keep host and harmless paths, drop queries, fragments and token paths.
  out = out.replace(URL_PATTERN, sanitizeUrl);

  // 2. Email addresses (before names, so a name inside an address can't break it): stable placeholders, so "same sender" layouts stay recognizable.
  const emails = new Map<string, string>();
  out = out.replace(EMAIL, (match) => {
    if (SAFE_EMAIL_DOMAINS.test(match)) return match;
    const key = match.toLowerCase();
    if (!emails.has(key)) emails.set(key, `person${emails.size + 1}@example.com`);
    return emails.get(key)!;
  });

  // 3. Owner-supplied personal strings, longest first so "Jane Doe" wins over "Jane".
  const personal = [...new Set((options.personal ?? []).map((s) => s.trim()).filter((s) => s.length >= 2))].sort(
    (a, b) => b.length - a.length,
  );
  for (const value of personal) {
    out = out.replace(new RegExp(escapeRegExp(value), "gi"), "[REDACTED]");
  }

  // 4. Order and transaction numbers.
  out = out.replace(ORDER_NUMBER, (_m, word: string, sep: string) => `${word}${sep}ORDER-000000`);

  // 5. Phone numbers and opaque tokens.
  out = out.replace(PHONE, "[PHONE]");
  out = out.replace(OPAQUE_TOKEN, "[TOKEN]");

  return out;
}

// ---------------------------------------------------------------------------
// Secret detection (used by CI to block commits that still contain secrets)
// ---------------------------------------------------------------------------

export type SecretFinding = { kind: string; match: string; line: number };

const SECRET_RULES: { kind: string; pattern: RegExp; allow?: (match: string) => boolean }[] = [
  {
    kind: "email address",
    pattern: EMAIL,
    allow: (m) =>
      SAFE_EMAIL_DOMAINS.test(m) ||
      /^noreply@(?:anthropic\.com|github\.com)$/i.test(m) ||
      // Gmail's public forwarding-confirmation sender, matched by the intake parser.
      /^forwarding-noreply@google\.com$/i.test(m) ||
      // Resend's public test sender, the alert's fallback "from".
      /^onboarding@resend\.dev$/i.test(m) ||
      /@users\.noreply\.github\.com$/i.test(m) ||
      // npm package names and image paths like "pkg@1.2.3" or "icon@2x.png" aren't addresses.
      /@\d/.test(m) ||
      /\.(?:png|jpe?g|svg|webp|gif)$/i.test(m),
  },
  { kind: "JWT", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  {
    kind: "signed URL",
    pattern: /https?:\/\/[^\s"'<>]*[?&](?:X-Amz-Signature|X-Goog-Signature|Signature|sig|token|access_token|Expires|se)=[^\s"'<>&]+/gi,
  },
  { kind: "Supabase secret key", pattern: /\bsb_secret_[A-Za-z0-9_-]{10,}/g },
  { kind: "Anthropic API key", pattern: /\bsk-ant-[A-Za-z0-9_-]{10,}/g },
  { kind: "Resend API key", pattern: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8,}/g },
  { kind: "Svix webhook secret", pattern: /\bwhsec_[A-Za-z0-9+/=]{16,}/g },
  { kind: "private key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

export function findSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    for (const rule of SECRET_RULES) {
      for (const match of line.matchAll(new RegExp(rule.pattern.source, rule.pattern.flags))) {
        if (rule.allow?.(match[0])) continue;
        findings.push({ kind: rule.kind, match: match[0], line: index + 1 });
      }
    }
  });
  return findings;
}
