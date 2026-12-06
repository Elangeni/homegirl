// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/intake
// The model is replaced by a stand-in that answers from a table and counts its calls.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { INBOUND_BUCKET, processIntake, recordInbound, type ParsedNote } from "./pipeline";
import type { ModelCall, Reading } from "./fallback";
import type { InboundMessage } from "./message";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

describe.skipIf(!enabled)("model fallback against Postgres", () => {
  let db: SupabaseClient;
  let ownerId: string;
  const run = Date.now().toString(36);

  // Emails no deterministic parser reads: an indie pattern receipt, a clothing receipt and a newsletter.
  const emails: Record<string, InboundMessage> = {
    [`em-indie-${run}`]: {
      messageId: `indie-${run}@example.com`,
      from: "hello@example.com",
      fromName: "Example Indie Patterns",
      subject: "Receipt 7781",
      receivedAt: "2026-12-05T10:00:00.000Z",
      text: "Example Indie Patterns\nReceipt 7781\n\nJuniper Cardigan Pattern (PDF)  $9.00\n",
      html: null,
    },
    [`em-clothes-${run}`]: {
      messageId: `clothes-${run}@example.com`,
      from: "orders@example.net",
      fromName: "Example Clothing",
      subject: "Order 55 confirmed",
      receivedAt: "2026-12-05T11:00:00.000Z",
      text: "Example Clothing\nOrder 55\n\nLinen shirt, Pattern: Floral  $40.00\n",
      html: null,
    },
    [`em-news-${run}`]: {
      messageId: `news-${run}@example.com`,
      from: "news@example.org",
      fromName: "A Newsletter",
      subject: "This week's news",
      receivedAt: "2026-12-05T12:00:00.000Z",
      text: "Nothing to buy here.",
      html: null,
    },
  };
  const answers: Record<string, Reading> = {
    [`em-indie-${run}`]: {
      kind: "order",
      seller: "Example Indie Patterns",
      order_number: "7781",
      items: [{ title: "Juniper Cardigan Pattern (PDF)", price: 9, format: "pdf", is_pattern: true }],
    },
    [`em-clothes-${run}`]: {
      kind: "order",
      seller: "Example Clothing",
      order_number: "55",
      items: [{ title: "Linen shirt, Pattern: Floral", price: 40, format: null, is_pattern: false }],
    },
    [`em-news-${run}`]: { kind: "other", seller: null, order_number: null, items: [] },
  };

  let calls = 0;
  const model: ModelCall = async (text) => {
    calls++;
    const id = Object.keys(emails).find((k) => text.includes(emails[k].subject))!;
    return { reading: answers[id], inputTokens: 5000, outputTokens: 300, refused: false };
  };
  const fetcher = (async (input: string | URL | Request) => {
    const m = emails[decodeURIComponent(String(input).split("/").pop() ?? "")];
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
  const deliver = (id: string) =>
    recordInbound(db, ownerId, { email_id: id, message_id: `<${emails[id].messageId}>`, from: emails[id].from, subject: emails[id].subject });

  async function source(id: string) {
    const { data } = await db.from("sources").select("id, raw, raw_storage_path").eq("owner_id", ownerId).eq("raw->>email_id", id).single();
    return data as { id: string; raw: { from: string | null; subject: string | null; parsed?: ParsedNote }; raw_storage_path: string | null };
  }

  beforeAll(async () => {
    db = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const made = await db.auth.admin.createUser({ email: `fallback-${run}@example.com`, password: `test-only-${run}-password`, email_confirm: true });
    if (made.error) throw made.error;
    ownerId = made.data.user.id;
  });

  it("waits, without calling anything, while the model reader is off", async () => {
    await deliver(`em-indie-${run}`);
    const summary = await processIntake(db, ownerId, { budgetMs: 10_000, resendKey: "k", fetcher, modelCall: null });
    expect(summary.unreadable).toBe(1);
    expect((await source(`em-indie-${run}`)).raw.parsed).toMatchObject({ kind: "unreadable", waiting: true });
  });

  it("waits when this month's budget is spent", async () => {
    const summary = await processIntake(db, ownerId, { budgetMs: 10_000, resendKey: "k", fetcher, modelCall: model, capUsd: 0 });
    expect(calls).toBe(0);
    expect(summary.unreadable).toBe(1);
  });

  it("reads a receipt no parser knows once the reader is on, and files it", async () => {
    const summary = await processIntake(db, ownerId, { budgetMs: 10_000, resendKey: "k", fetcher, modelCall: model, capUsd: 1 });
    expect(calls).toBe(1);
    expect(summary).toMatchObject({ read: 1, unreadable: 0, failed: 0 });
    expect(summary.newPatterns).toBe(1);
    expect((await source(`em-indie-${run}`)).raw.parsed).toMatchObject({ kind: "receipt", parser: "model", seller: "Example Indie Patterns" });

    const { data: readings } = await db.from("model_readings").select("input_tokens, output_tokens, cost_usd").eq("owner_id", ownerId);
    expect(readings).toHaveLength(1);
    expect(Number(readings![0].cost_usd)).toBeCloseTo(0.00065);
    const { data: patterns } = await db.from("patterns").select("name").eq("owner_id", ownerId);
    expect(patterns?.map((p) => p.name)).toEqual(["Juniper Cardigan Pattern (PDF)"]);
  });

  it("never pays twice for the same email", async () => {
    // Force a re-parse of the same email: the stored reading is reused.
    const s = await source(`em-indie-${run}`);
    await db.from("jobs").update({ status: "pending", attempts: 0, run_after: new Date().toISOString() }).eq("source_id", s.id).eq("step", "parse");
    const summary = await processIntake(db, ownerId, { budgetMs: 10_000, resendKey: "k", fetcher, modelCall: model, capUsd: 1 });
    expect(summary.read).toBe(1);
    expect(summary.newPatterns).toBe(0);
    expect(calls).toBe(1);
  });

  it("files a receipt with no patterns as an order only", async () => {
    await deliver(`em-clothes-${run}`);
    const summary = await processIntake(db, ownerId, { budgetMs: 10_000, resendKey: "k", fetcher, modelCall: model, capUsd: 1 });
    expect(summary).toMatchObject({ read: 1, newOrders: 1, newPatterns: 0 });
    const { data: orders } = await db.from("orders").select("order_number, merchants(name), order_lines(title, is_pattern)").eq("owner_id", ownerId).eq("order_number", "55");
    expect(orders).toEqual([
      { order_number: "55", merchants: { name: "Example Clothing" }, order_lines: [{ title: "Linen shirt, Pattern: Floral", is_pattern: false }] },
    ]);
    const { count } = await db.from("acquisitions").select("id", { count: "exact", head: true }).eq("owner_id", ownerId);
    expect(count).toBe(1);
  });

  it("forgets an email that isn't a purchase: copy deleted, sender and subject cleared", async () => {
    await deliver(`em-news-${run}`);
    const summary = await processIntake(db, ownerId, { budgetMs: 10_000, resendKey: "k", fetcher, modelCall: model, capUsd: 1 });
    expect(summary.ignored).toBe(1);
    const s = await source(`em-news-${run}`);
    expect(s.raw).toMatchObject({ from: null, subject: null, parsed: { kind: "ignored" } });
    expect(s.raw_storage_path).toBeNull();
    const { data: left } = await db.storage.from(INBOUND_BUCKET).list(ownerId);
    expect(left).toHaveLength(2); // the two receipts' copies remain
  });

  it("does nothing more when a forgotten email is delivered again", async () => {
    await deliver(`em-news-${run}`);
    const before = calls;
    const summary = await processIntake(db, ownerId, { budgetMs: 5_000, resendKey: "k", fetcher, modelCall: model, capUsd: 1 });
    expect(summary.processed).toBe(0);
    expect(calls).toBe(before);
  });
});
