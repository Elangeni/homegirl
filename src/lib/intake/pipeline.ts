/**
 * Live intake pipeline. Each inbound email is a source; its steps are jobs keyed by
 * source + step, so duplicate webhook deliveries and retries land on the same rows.
 *
 *   webhook → record   source (kind email, key = Message-ID) + "fetch" job
 *   fetch            → full message from Resend, kept privately as JSON → "parse" job
 *   parse            → known-sender parser → keyed writer (same as the seed import)
 *
 * Runs with the job client (secret key), scoped to the single owner explicitly.
 * Emails no parser can read are marked, listed on Sources, and tried again when the
 * parsers change; they never notify anyone.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeKey } from "../keys";
import { writeSeedImport } from "../seed/write";
import { messageKey, parseFrom, type InboundMessage } from "./message";
import { classify, PARSER_VERSION } from "./parsers";
import { receiptPlan } from "./plan";

export const INBOUND_BUCKET = "inbound-email";
const MAX_ATTEMPTS = 5;
const RESEND_API = "https://api.resend.com";

/** The email.received webhook's data, as Resend documents it (metadata only). */
export type ReceivedEvent = {
  email_id: string;
  created_at?: string;
  from?: string;
  to?: string[];
  message_id?: string | null;
  subject?: string | null;
};

export type ParsedNote =
  | {
      kind: "receipt";
      parser: string;
      version: number;
      seller: string;
      lines: number;
      patterns: number;
    }
  | {
      kind: "gmail_forwarding";
      version: number;
      confirmUrl: string | null;
      code: string | null;
      forwarder: string | null;
    }
  | { kind: "unreadable"; version: number; reason: string };

type SourceRaw = {
  provider: "resend";
  email_id: string;
  from: string | null;
  subject: string | null;
  received_at: string | null;
  parsed?: ParsedNote;
};

function check<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`Couldn't ${what}: ${result.error.message}`);
  return result.data as T;
}

/** Records a delivery: one source and its first job. Safe to call twice for the same email. */
export async function recordInbound(supabase: SupabaseClient, ownerId: string, event: ReceivedEvent): Promise<string> {
  if (!event.email_id) throw new Error("The webhook had no email id.");
  const externalId = messageKey(event.message_id) ?? `resend:${event.email_id}`;
  const raw: SourceRaw = {
    provider: "resend",
    email_id: event.email_id,
    from: event.from?.toLowerCase() ?? null,
    subject: event.subject?.slice(0, 300) ?? null,
    received_at: event.created_at ?? null,
  };
  check(
    await supabase.from("sources").upsert(
      {
        owner_id: ownerId,
        kind: "email",
        external_id: externalId,
        reference: raw.subject,
        raw,
      },
      { onConflict: "owner_id,kind,external_id", ignoreDuplicates: true },
    ),
    "save the email",
  );
  const source = check<{ id: string }>(
    await supabase
      .from("sources")
      .select("id")
      .eq("owner_id", ownerId)
      .eq("kind", "email")
      .eq("external_id", externalId)
      .single(),
    "read the email",
  );
  await enqueue(supabase, ownerId, source.id, "fetch");
  return source.id;
}

async function enqueue(supabase: SupabaseClient, ownerId: string, sourceId: string, step: "fetch" | "parse") {
  check(
    await supabase
      .from("jobs")
      .upsert(
        { owner_id: ownerId, source_id: sourceId, step },
        { onConflict: "source_id,step", ignoreDuplicates: true },
      ),
    `queue ${step}`,
  );
}

/** Fetches the full email from Resend's Received emails API. */
export async function fetchReceived(
  emailId: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<InboundMessage> {
  const response = await fetcher(`${RESEND_API}/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) throw new Error(`Resend answered ${response.status} for this email.`);
  const body = (await response.json()) as {
    from?: string;
    subject?: string;
    html?: string | null;
    text?: string | null;
    created_at?: string;
    message_id?: string | null;
    headers?: Record<string, string> | null;
  };
  const header = parseFrom(body.headers?.from ?? body.from);
  return {
    messageId: messageKey(body.message_id) ?? `resend:${emailId}`,
    from: header.address ?? (body.from ?? "").toLowerCase(),
    fromName: header.name,
    subject: body.subject ?? "",
    receivedAt: body.created_at ?? new Date().toISOString(),
    text: body.text ?? null,
    html: body.html ?? null,
  };
}

function storagePath(ownerId: string, externalId: string) {
  return `${ownerId}/${createHash("sha256").update(externalId).digest("hex").slice(0, 32)}.json`;
}

type StepContext = {
  supabase: SupabaseClient;
  ownerId: string;
  resendKey: string | undefined;
  fetcher?: typeof fetch;
};

async function runFetch(ctx: StepContext, source: { id: string; external_id: string; raw: SourceRaw }) {
  if (!ctx.resendKey) throw new Error("RESEND_API_KEY isn't set.");
  const message = await fetchReceived(source.raw.email_id, ctx.resendKey, ctx.fetcher);
  const path = storagePath(ctx.ownerId, source.external_id);
  const upload = await ctx.supabase.storage
    .from(INBOUND_BUCKET)
    .upload(path, new Blob([JSON.stringify(message)], { type: "application/json" }), {
      contentType: "application/json",
      upsert: true,
    });
  if (upload.error) throw new Error(`Couldn't keep the email: ${upload.error.message}`);
  check(
    await ctx.supabase
      .from("sources")
      .update({ raw_storage_path: path, fetched_at: new Date().toISOString() })
      .eq("id", source.id),
    "note where the email is kept",
  );
  await enqueue(ctx.supabase, ctx.ownerId, source.id, "parse");
}

async function loadMessage(supabase: SupabaseClient, path: string): Promise<InboundMessage> {
  const { data, error } = await supabase.storage.from(INBOUND_BUCKET).download(path);
  if (error || !data) throw new Error(`Couldn't read the kept email: ${error?.message ?? "missing"}`);
  return JSON.parse(await data.text()) as InboundMessage;
}

export type ParseOutcome = {
  kind: ParsedNote["kind"];
  newPatterns: number;
  newAcquisitions: number;
};

async function runParse(
  ctx: StepContext,
  source: {
    id: string;
    external_id: string;
    raw: SourceRaw;
    raw_storage_path: string | null;
  },
): Promise<ParseOutcome> {
  if (!source.raw_storage_path) throw new Error("The email hasn't been fetched yet.");
  const message = await loadMessage(ctx.supabase, source.raw_storage_path);
  const result = classify(message);
  let note: ParsedNote;
  const outcome: ParseOutcome = {
    kind: result.kind,
    newPatterns: 0,
    newAcquisitions: 0,
  };

  if (result.kind === "receipt") {
    const designers = check<{ normalized_name: string; aliases: string[] }[]>(
      await ctx.supabase.from("designers").select("normalized_name, aliases").eq("owner_id", ctx.ownerId),
      "read designers",
    );
    const known = new Set(
      designers.flatMap((d) => [d.normalized_name, ...d.aliases.map((a) => normalizeKey(a) ?? "")]),
    );
    const plan = receiptPlan(source.external_id, result.receipt, known);
    if (plan.problems.length) {
      note = {
        kind: "unreadable",
        version: PARSER_VERSION,
        reason: plan.problems.join(" "),
      };
      outcome.kind = "unreadable";
    } else {
      const summary = await writeSeedImport(ctx.supabase, ctx.ownerId, plan, {
        sourceKind: "email",
      });
      outcome.newPatterns = summary.newPatterns;
      outcome.newAcquisitions = summary.newAcquisitions;
      note = {
        kind: "receipt",
        parser: result.receipt.parser,
        version: PARSER_VERSION,
        seller: result.receipt.seller,
        lines: result.receipt.items.length,
        patterns: plan.patterns.length,
      };
    }
  } else if (result.kind === "gmail_forwarding") {
    note = {
      kind: "gmail_forwarding",
      version: PARSER_VERSION,
      confirmUrl: result.confirmUrl,
      code: result.code,
      forwarder: result.forwarder,
    };
  } else {
    note = {
      kind: "unreadable",
      version: PARSER_VERSION,
      reason: result.reason,
    };
  }
  check(
    await ctx.supabase
      .from("sources")
      .update({ raw: { ...source.raw, parsed: note } })
      .eq("id", source.id),
    "note the result",
  );
  return outcome;
}

export type IntakeSummary = {
  processed: number;
  failed: number;
  read: number;
  unreadable: number;
  newPatterns: number;
  newAcquisitions: number;
  errors: string[];
};

/**
 * Works through due intake jobs until the budget is spent. A failed step is retried
 * with backoff (1, 2, 4… hours) up to five times; a receipt no parser can read isn't
 * a failure, and is re-parsed only once the parsers have changed.
 */
export async function processIntake(
  supabase: SupabaseClient,
  ownerId: string,
  options: {
    budgetMs: number;
    resendKey?: string;
    fetcher?: typeof fetch;
    sourceIds?: string[];
  },
): Promise<IntakeSummary> {
  const started = Date.now();
  const summary: IntakeSummary = {
    processed: 0,
    failed: 0,
    read: 0,
    unreadable: 0,
    newPatterns: 0,
    newAcquisitions: 0,
    errors: [],
  };
  const ctx: StepContext = {
    supabase,
    ownerId,
    resendKey: options.resendKey,
    fetcher: options.fetcher,
  };
  if (!options.sourceIds) await requeueUnreadable(supabase, ownerId);

  while (Date.now() - started < options.budgetMs) {
    let query = supabase
      .from("jobs")
      .select("id, step, attempts, source_id, sources(id, external_id, raw, raw_storage_path)")
      .eq("owner_id", ownerId)
      .in("status", ["pending", "failed"])
      .lte("run_after", new Date().toISOString())
      .lt("attempts", MAX_ATTEMPTS)
      .in("step", ["fetch", "parse"])
      .order("run_after", { ascending: true })
      .limit(1);
    if (options.sourceIds) query = query.in("source_id", options.sourceIds);
    type JobRow = {
      id: string;
      step: "fetch" | "parse";
      attempts: number;
      source_id: string;
      sources: {
        id: string;
        external_id: string;
        raw: SourceRaw;
        raw_storage_path: string | null;
      } | null;
    };
    const [job] = check<unknown>(await query, "read the intake queue") as JobRow[];
    if (!job?.sources) break;

    // Claim it: only one runner moves a job from pending/failed to running.
    const claimed = check<{ id: string }[]>(
      await supabase
        .from("jobs")
        .update({
          status: "running",
          attempts: job.attempts + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", job.id)
        .eq("attempts", job.attempts)
        .in("status", ["pending", "failed"])
        .select("id"),
      "claim a job",
    );
    if (!claimed.length) continue;
    summary.processed += 1;
    try {
      if (job.step === "fetch") await runFetch(ctx, job.sources);
      else {
        const outcome = await runParse(ctx, job.sources);
        if (outcome.kind === "unreadable") summary.unreadable += 1;
        else summary.read += 1;
        summary.newPatterns += outcome.newPatterns;
        summary.newAcquisitions += outcome.newAcquisitions;
      }
      check(
        await supabase
          .from("jobs")
          .update({
            status: "done",
            last_error: null,
            finished_at: new Date().toISOString(),
          })
          .eq("id", job.id),
        "finish a job",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong.";
      summary.failed += 1;
      summary.errors.push(message);
      const retryAt = new Date(Date.now() + 2 ** job.attempts * 3_600_000).toISOString();
      await supabase
        .from("jobs")
        .update({
          status: "failed",
          last_error: message.slice(0, 500),
          run_after: retryAt,
        })
        .eq("id", job.id);
    }
  }
  return summary;
}

/** Emails that couldn't be read go back in the queue once the parsers are newer than they were. */
async function requeueUnreadable(supabase: SupabaseClient, ownerId: string) {
  const sources = check<{ id: string; raw: SourceRaw | null }[]>(
    await supabase
      .from("sources")
      .select("id, raw")
      .eq("owner_id", ownerId)
      .eq("kind", "email")
      .eq("raw->parsed->>kind", "unreadable"),
    "read unreadable emails",
  );
  const stale = sources.filter((s) => (s.raw?.parsed?.version ?? 0) < PARSER_VERSION).map((s) => s.id);
  if (!stale.length) return;
  check(
    await supabase
      .from("jobs")
      .update({
        status: "pending",
        attempts: 0,
        run_after: new Date().toISOString(),
        last_error: null,
      })
      .eq("step", "parse")
      .in("source_id", stale),
    "requeue unreadable emails",
  );
}
