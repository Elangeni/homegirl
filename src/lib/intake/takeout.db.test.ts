// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/intake
// Uploads as the signed-in owner (row-level security and storage policies apply), then
// reads with the job client, as the nightly run does. The model is a stand-in.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { ModelCall } from "./fallback";
import type { InboundMessage } from "./message";
import { INBOUND_BUCKET, processIntake, recordInbound, recordTakeout } from "./pipeline";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

describe.skipIf(!enabled)("Takeout history against Postgres", () => {
  let jobs: SupabaseClient;
  let owner: SupabaseClient;
  let ownerId: string;
  const run = Date.now().toString(36);

  const old: InboundMessage = {
    messageId: `old-${run}@example.com`,
    from: "hello@example.com",
    fromName: "Example Indie Patterns",
    subject: "Receipt 1201",
    receivedAt: "2024-03-02T10:00:00.000Z",
    text: "Example Indie Patterns\nReceipt 1201\n\nWillow Top Pattern (PDF)  $11.00\n",
    html: null,
  };
  let calls = 0;
  const model: ModelCall = async () => {
    calls++;
    return {
      reading: {
        kind: "pattern_purchase",
        seller: "Example Indie Patterns",
        order_number: "1201",
        items: [{ title: "Willow Top Pattern (PDF)", price: 11, format: "pdf", is_pattern: true }],
      },
      inputTokens: 4000,
      outputTokens: 200,
      refused: false,
    };
  };

  beforeAll(async () => {
    jobs = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const email = `takeout-${run}@example.com`;
    const password = `test-only-${run}-password`;
    const made = await jobs.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error) throw made.error;
    ownerId = made.data.user.id;
    owner = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const signedIn = await owner.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
  });

  it("keeps an old email as the owner and queues it", async () => {
    expect(await recordTakeout(owner, ownerId, old)).toBe("added");
    const { data } = await owner.from("sources").select("raw, raw_storage_path").eq("external_id", old.messageId).single();
    expect(data!.raw).toMatchObject({ provider: "takeout", email_id: null, subject: "Receipt 1201" });
    expect(data!.raw_storage_path).toMatch(new RegExp(`^${ownerId}/`));
    const { data: job } = await owner.from("jobs").select("step, status").eq("owner_id", ownerId);
    expect(job).toEqual([{ step: "parse", status: "pending" }]);
  });

  it("changes nothing when the same mailbox is uploaded again", async () => {
    expect(await recordTakeout(owner, ownerId, old)).toBe("already_had");
    const { count } = await owner.from("sources").select("id", { count: "exact", head: true }).eq("owner_id", ownerId);
    expect(count).toBe(1);
  });

  it("is read by the nightly pipeline like a forwarded receipt", async () => {
    const summary = await processIntake(jobs, ownerId, { budgetMs: 10_000, resendKey: undefined, modelCall: model, capUsd: 1 });
    expect(summary).toMatchObject({ read: 1, failed: 0, newPatterns: 1 });
    expect(calls).toBe(1);
    const { data: acq } = await jobs.from("acquisitions").select("acquired_on, seller, order_number").eq("owner_id", ownerId);
    expect(acq).toEqual([{ acquired_on: "2024-03-02", seller: "Example Indie Patterns", order_number: "1201" }]);
  });

  it("leaves an email that was also forwarded to the forwarded copy", async () => {
    const forwarded = { ...old, messageId: `fwd-${run}@example.com`, subject: "Receipt 1300" };
    await recordInbound(jobs, ownerId, { email_id: `em-${run}`, message_id: `<${forwarded.messageId}>`, subject: forwarded.subject });
    expect(await recordTakeout(owner, ownerId, forwarded)).toBe("already_had");
    const { data } = await jobs.from("sources").select("raw").eq("external_id", forwarded.messageId).single();
    expect(data!.raw.provider).toBe("resend");
    const { data: kept } = await jobs.storage.from(INBOUND_BUCKET).list(ownerId);
    expect(kept).toHaveLength(1);
  });

  it("can't write into someone else's folder", async () => {
    const upload = await owner.storage.from(INBOUND_BUCKET).upload(`not-${ownerId}/x.json`, new Blob(["{}"], { type: "application/json" }));
    expect(upload.error).not.toBeNull();
  });
});
