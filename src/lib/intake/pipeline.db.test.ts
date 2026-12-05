// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/intake
// Resend's API is replaced by a stand-in that serves the synthetic fixtures.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { InboundMessage } from "./message";
import { processIntake, recordInbound, type ParsedNote } from "./pipeline";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

function fixture(path: string): InboundMessage {
  return JSON.parse(readFileSync(join(process.cwd(), "fixtures/receipts", path), "utf8")) as InboundMessage;
}

describe.skipIf(!enabled)("live intake against Postgres", () => {
  let db: SupabaseClient;
  let ownerId: string;
  const run = Date.now().toString(36);
  const shopify = fixture("shopify/synthetic-default-template.json");
  const gmail = fixture("gmail-forwarding/synthetic-confirmation.json");
  const unreadable: InboundMessage = {
    messageId: `unknown-${run}@example.com`,
    from: "news@example.org",
    fromName: "A Newsletter",
    subject: "This week's news",
    receivedAt: "2026-12-04T09:00:00.000Z",
    text: "Nothing to buy here.",
    html: null,
  };
  // Message ids carry the run so repeated test runs don't collide with each other.
  const emails: Record<string, InboundMessage> = {
    [`em-shop-${run}`]: { ...shopify, messageId: `shop-${run}@example.com` },
    [`em-gmail-${run}`]: { ...gmail, messageId: `gmail-${run}@example.com` },
    [`em-unknown-${run}`]: unreadable,
  };
  let calls = 0;
  const fetcher = (async (input: string | URL | Request) => {
    calls++;
    const id = decodeURIComponent(String(input).split("/").pop() ?? "");
    const m = emails[id];
    if (!m) return new Response("{}", { status: 404 });
    return Response.json({
      from: `${m.fromName} <${m.from}>`,
      subject: m.subject,
      html: m.html,
      text: m.text,
      created_at: m.receivedAt,
      message_id: `<${m.messageId}>`,
      headers: { from: `${m.fromName} <${m.from}>` },
    });
  }) as typeof fetch;

  const event = (id: string) => ({
    email_id: id,
    message_id: `<${emails[id].messageId}>`,
    from: emails[id].from,
    subject: emails[id].subject,
  });

  async function counts() {
    const [patterns, acquisitions, sources, jobs] = await Promise.all(
      ["patterns", "acquisitions", "sources", "jobs"].map((t) =>
        db.from(t).select("id", { count: "exact", head: true }).eq("owner_id", ownerId),
      ),
    );
    return {
      patterns: patterns.count,
      acquisitions: acquisitions.count,
      sources: sources.count,
      jobs: jobs.count,
    };
  }

  async function note(id: string): Promise<ParsedNote | undefined> {
    const { data } = await db.from("sources").select("raw").eq("owner_id", ownerId).eq("raw->>email_id", id).single();
    return (data?.raw as { parsed?: ParsedNote } | null)?.parsed;
  }

  beforeAll(async () => {
    db = createClient(url, process.env.SUPABASE_SECRET_KEY!, {
      auth: { persistSession: false },
    });
    const made = await db.auth.admin.createUser({
      email: `intake-${run}@example.com`,
      password: `test-only-${run}-password`,
      email_confirm: true,
    });
    if (made.error) throw made.error;
    ownerId = made.data.user.id;
  });

  it("records a delivery once, however often the webhook fires", async () => {
    const a = await recordInbound(db, ownerId, event(`em-shop-${run}`));
    const b = await recordInbound(db, ownerId, event(`em-shop-${run}`));
    expect(a).toBe(b);
    expect(await counts()).toMatchObject({ sources: 1, jobs: 1 });
  });

  it("fetches, parses and files a receipt into the library", async () => {
    const summary = await processIntake(db, ownerId, {
      budgetMs: 20_000,
      resendKey: "test-key",
      fetcher,
    });
    expect(summary.errors).toEqual([]);
    expect(summary.read).toBe(1);
    expect(summary.newPatterns).toBeGreaterThan(0);
    expect(summary.newAcquisitions).toBeGreaterThan(0);
    expect(await note(`em-shop-${run}`)).toMatchObject({
      kind: "receipt",
      parser: "shopify",
    });

    const { data: acq } = await db.from("acquisitions").select("seller, line_item_key").eq("owner_id", ownerId);
    expect(acq?.every((a) => a.seller === shopify.fromName)).toBe(true);
  });

  it("changes nothing when the same email arrives and is processed again", async () => {
    const before = await counts();
    await recordInbound(db, ownerId, event(`em-shop-${run}`));
    const fetchesBefore = calls;
    const summary = await processIntake(db, ownerId, {
      budgetMs: 5_000,
      resendKey: "test-key",
      fetcher,
    });
    expect(summary.processed).toBe(0);
    expect(calls).toBe(fetchesBefore);
    expect(await counts()).toEqual(before);
  });

  it("notes a Gmail forwarding confirmation and marks unknown mail unreadable without failing", async () => {
    await recordInbound(db, ownerId, event(`em-gmail-${run}`));
    await recordInbound(db, ownerId, event(`em-unknown-${run}`));
    const before = await counts();
    const summary = await processIntake(db, ownerId, {
      budgetMs: 20_000,
      resendKey: "test-key",
      fetcher,
    });
    expect(summary.failed).toBe(0);
    expect(summary.unreadable).toBe(1);
    expect(await note(`em-gmail-${run}`)).toMatchObject({
      kind: "gmail_forwarding",
    });
    expect(await note(`em-unknown-${run}`)).toMatchObject({
      kind: "unreadable",
    });
    expect((await counts()).patterns).toBe(before.patterns);
  });

  it("retries a failed fetch later instead of losing the email", async () => {
    await recordInbound(db, ownerId, {
      email_id: `em-missing-${run}`,
      message_id: `<missing-${run}@example.com>`,
    });
    const summary = await processIntake(db, ownerId, {
      budgetMs: 5_000,
      resendKey: "test-key",
      fetcher,
    });
    expect(summary.failed).toBe(1);
    const { data } = await db
      .from("jobs")
      .select("status, attempts, run_after")
      .eq("owner_id", ownerId)
      .eq("status", "failed");
    expect(data).toHaveLength(1);
    expect(data![0].attempts).toBe(1);
    expect(new Date(data![0].run_after).getTime()).toBeGreaterThan(Date.now());
  });
});
