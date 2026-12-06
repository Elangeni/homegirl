/**
 * Live intake pipeline. Each inbound email is a source; its steps are jobs keyed by
 * source + step, so duplicate webhook deliveries and retries land on the same rows.
 *
 *   webhook → record   source (kind email, key = Message-ID) + "fetch" job
 *   fetch            → full message from Resend, kept privately as JSON → "parse" job
 *   parse            → known-sender parser → keyed writer (same as the seed import)
 *
 * Google Takeout history skips the webhook and fetch: recordTakeout keeps each email
 * and queues its parse directly. The key is the same Message-ID, so an email that was
 * also forwarded is only ever one source.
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
import { linkAcquisitions, orderPlan, writeOrder } from "../purchases/orders";
import { DEFAULT_MONTHLY_CAP_USD, emailText, readWithModel, receiptFromReading, type ModelCall } from "./fallback";
import { classify, PARSER_VERSION } from "./parsers";
import type { Classified, PurchaseUpdateRole, Receipt } from "./parsers/types";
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
  | { kind: "receipt"; parser: string; version: number; seller: string; lines: number; patterns: number; order?: boolean }
  /** A shipping, delivery or cancellation email: the copy is kept for Deliveries (milestone 2). */
  | { kind: "purchase_update"; version: number; role: PurchaseUpdateRole }
  | { kind: "gmail_forwarding"; version: number; confirmUrl: string | null; code: string | null; forwarder: string | null }
  /** Not a purchase: the kept copy is deleted and only this note remains. */
  | { kind: "ignored"; version: number; reason: string }
  /** waiting: the model reader could read it later (it was off, or the month's budget was spent). */
  | { kind: "unreadable"; version: number; reason: string; waiting?: boolean };

type SourceRaw = {
  provider: "resend" | "takeout";
  /** Resend's id for a forwarded email; null for Takeout history. */
  email_id: string | null;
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

export type TakeoutOutcome = "added" | "already_had";

/**
 * Keeps one email from a Takeout mailbox and queues it to be read. Runs with the
 * signed-in owner's client. Safe to run twice: an email already kept (forwarded, or
 * from an earlier upload) is left as it is.
 */
export async function recordTakeout(supabase: SupabaseClient, ownerId: string, message: InboundMessage): Promise<TakeoutOutcome> {
  const externalId = messageKey(message.messageId);
  if (!externalId) throw new Error("The email has no Message-ID.");
  const raw: SourceRaw = {
    provider: "takeout",
    email_id: null,
    from: message.from.toLowerCase() || null,
    subject: message.subject.slice(0, 300) || null,
    received_at: message.receivedAt,
  };
  check(
    await supabase
      .from("sources")
      .upsert(
        { owner_id: ownerId, kind: "email", external_id: externalId, reference: raw.subject, raw },
        { onConflict: "owner_id,kind,external_id", ignoreDuplicates: true },
      ),
    "save the email",
  );
  const source = check<{ id: string; raw: SourceRaw; raw_storage_path: string | null }>(
    await supabase
      .from("sources")
      .select("id, raw, raw_storage_path")
      .eq("owner_id", ownerId)
      .eq("kind", "email")
      .eq("external_id", externalId)
      .single(),
    "read the email",
  );
  // Kept already, read already, or forwarded and waiting for its own fetch.
  if (source.raw_storage_path || source.raw.parsed || source.raw.provider !== "takeout") return "already_had";

  const path = storagePath(ownerId, externalId);
  const upload = await supabase.storage
    .from(INBOUND_BUCKET)
    .upload(path, new Blob([JSON.stringify({ ...message, messageId: externalId })], { type: "application/json" }), {
      contentType: "application/json",
      upsert: false,
    });
  // A copy left by an interrupted earlier upload is the same email: use it.
  if (upload.error && !/exists|duplicate/i.test(upload.error.message)) {
    throw new Error(`Couldn't keep the email: ${upload.error.message}`);
  }
  check(
    await supabase
      .from("sources")
      .update({ raw_storage_path: path, fetched_at: new Date().toISOString() })
      .eq("id", source.id)
      .eq("owner_id", ownerId),
    "note where the email is kept",
  );
  await enqueue(supabase, ownerId, source.id, "parse");
  return "added";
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
  /** The model fallback; null when it's off. */
  modelCall: ModelCall | null;
  capUsd: number;
};

async function runFetch(ctx: StepContext, source: { id: string; external_id: string; raw: SourceRaw }) {
  if (!ctx.resendKey) throw new Error("RESEND_API_KEY isn't set.");
  if (!source.raw.email_id) throw new Error("This email has no Resend id to fetch.");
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
  newOrders: number;
};

async function fileReceipt(ctx: StepContext, externalId: string, receipt: Receipt) {
  const designers = check<{ normalized_name: string; aliases: string[] }[]>(
    await ctx.supabase.from("designers").select("normalized_name, aliases").eq("owner_id", ctx.ownerId),
    "read designers",
  );
  const known = new Set(designers.flatMap((d) => [d.normalized_name, ...d.aliases.map((a) => normalizeKey(a) ?? "")]));
  const plan = receiptPlan(externalId, receipt, known);
  if (plan.problems.length) return { ok: false as const, reason: plan.problems.join(" ") };
  const summary = await writeSeedImport(ctx.supabase, ctx.ownerId, plan, { sourceKind: "email" });
  return { ok: true as const, plan, summary };
}

/** A receipt whose every line is clearly something other than a pattern. */
function nothingButNonPatterns(receipt: Receipt) {
  return receipt.items.length > 0 && receipt.items.every((item) => item.isPattern === false);
}

async function runParse(
  ctx: StepContext,
  source: { id: string; external_id: string; raw: SourceRaw; raw_storage_path: string | null },
): Promise<ParseOutcome> {
  if (!source.raw_storage_path) throw new Error("The email hasn't been fetched yet.");
  const message = await loadMessage(ctx.supabase, source.raw_storage_path);
  const outcome: ParseOutcome = { kind: "unreadable", newPatterns: 0, newAcquisitions: 0, newOrders: 0 };
  let note: ParsedNote;

  // Deterministic parsers first; the model only when none of them recognizes the email.
  let result: Classified | { kind: "ignored"; reason: string } = classify(message);
  let waiting = false;
  if (result.kind === "unreadable") {
    const fallback = await readWithModel(ctx.supabase, ctx.ownerId, source.id, message, {
      call: ctx.modelCall,
      capUsd: ctx.capUsd,
    });
    if (fallback.kind === "reading") result = receiptFromReading(fallback.reading, message);
    else {
      result = { kind: "unreadable", reason: fallback.reason };
      waiting = fallback.retryable;
    }
  }

  if (result.kind === "receipt") {
    const receipt = result.receipt;
    // Every receipt is an order (Purchases), whether or not it holds a pattern.
    const order = orderPlan(receipt, message, emailText(message));
    const filedOrder = order ? await writeOrder(ctx.supabase, ctx.ownerId, source.id, order) : null;
    outcome.newOrders = filedOrder?.newOrder ? 1 : 0;

    // Pattern lines also go to Pattern Library, from the same source. A receipt the
    // library already filed (before orders existed) isn't filed again: what counts as
    // a pattern depends on which shops are known, so a second pass could add patterns.
    const previous = source.raw.parsed;
    const alreadyFiled = previous?.kind === "receipt";
    let patternProblem: string | null = null;
    let patterns = alreadyFiled ? previous.patterns : 0;
    if (alreadyFiled) {
      if (order && filedOrder) await linkAcquisitions(ctx.supabase, ctx.ownerId, source.id, filedOrder.orderId, order);
    } else if (!nothingButNonPatterns(receipt)) {
      const filed = await fileReceipt(ctx, source.external_id, receipt);
      if (!filed.ok) patternProblem = filed.reason;
      else {
        patterns = filed.plan.patterns.length;
        outcome.newPatterns = filed.summary.newPatterns;
        outcome.newAcquisitions = filed.summary.newAcquisitions;
        if (order && filedOrder) await linkAcquisitions(ctx.supabase, ctx.ownerId, source.id, filedOrder.orderId, order);
      }
    }

    // With a pattern problem the order (if any) is still filed; the pattern lines wait,
    // as an unreadable receipt does, for a parser change.
    if (patternProblem) note = { kind: "unreadable", version: PARSER_VERSION, reason: patternProblem };
    else if (!filedOrder && !patterns) note = { kind: "unreadable", version: PARSER_VERSION, reason: "The receipt has no seller name." };
    else {
      outcome.kind = "receipt";
      note = {
        kind: "receipt",
        parser: receipt.parser,
        version: PARSER_VERSION,
        seller: receipt.seller,
        lines: receipt.items.length,
        patterns,
        order: Boolean(filedOrder),
      };
    }
  } else if (result.kind === "purchase_update") {
    // Shipping, delivery and cancellation emails are kept, unread, for Deliveries.
    outcome.kind = "purchase_update";
    note = { kind: "purchase_update", version: PARSER_VERSION, role: result.role };
  } else if (result.kind === "gmail_forwarding") {
    outcome.kind = "gmail_forwarding";
    note = {
      kind: "gmail_forwarding",
      version: PARSER_VERSION,
      confirmUrl: result.confirmUrl,
      code: result.code,
      forwarder: result.forwarder,
    };
  } else if (result.kind === "ignored") {
    outcome.kind = "ignored";
    await forget(ctx, source);
    return outcome;
  } else {
    note = { kind: "unreadable", version: PARSER_VERSION, reason: result.reason, ...(waiting ? { waiting } : {}) };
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

/**
 * An email that isn't a purchase: delete the kept copy and its sender and
 * subject, keeping only a note so the same email isn't processed again.
 */
async function forget(ctx: StepContext, source: { id: string; raw: SourceRaw; raw_storage_path: string | null }) {
  if (source.raw_storage_path) {
    const removed = await ctx.supabase.storage.from(INBOUND_BUCKET).remove([source.raw_storage_path]);
    if (removed.error) throw new Error(`Couldn't delete the kept email: ${removed.error.message}`);
  }
  const raw: SourceRaw = {
    provider: source.raw.provider,
    email_id: source.raw.email_id,
    from: null,
    subject: null,
    received_at: source.raw.received_at,
    parsed: { kind: "ignored", version: PARSER_VERSION, reason: "Not a purchase." },
  };
  check(
    await ctx.supabase.from("sources").update({ raw, raw_storage_path: null }).eq("id", source.id),
    "forget the email",
  );
}

export type IntakeSummary = {
  processed: number;
  failed: number;
  read: number;
  unreadable: number;
  /** Emails that weren't purchases, forgotten. */
  ignored: number;
  /** Shipping, delivery and cancellation emails kept for Deliveries. */
  updates: number;
  newPatterns: number;
  newOrders: number;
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
    /** The model fallback for emails no parser reads; off when null or missing. */
    modelCall?: ModelCall | null;
    capUsd?: number;
  },
): Promise<IntakeSummary> {
  const started = Date.now();
  const summary: IntakeSummary = {
    processed: 0,
    failed: 0,
    read: 0,
    unreadable: 0,
    ignored: 0,
    updates: 0,
    newPatterns: 0,
    newOrders: 0,
    newAcquisitions: 0,
    errors: [],
  };
  const ctx: StepContext = {
    supabase,
    ownerId,
    resendKey: options.resendKey,
    fetcher: options.fetcher,
    modelCall: options.modelCall ?? null,
    capUsd: options.capUsd ?? DEFAULT_MONTHLY_CAP_USD,
  };
  if (!options.sourceIds) await requeueUnreadable(supabase, ownerId, Boolean(ctx.modelCall));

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
        else if (outcome.kind === "ignored") summary.ignored += 1;
        else if (outcome.kind === "purchase_update") summary.updates += 1;
        else summary.read += 1;
        summary.newPatterns += outcome.newPatterns;
        summary.newOrders += outcome.newOrders;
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

/**
 * Emails that couldn't be read go back in the queue once the parsers are newer than
 * they were, or, when the model reader is on, if they were waiting for it. Receipts
 * read by older parsers go back too, so they're filed as orders; the keyed writers
 * make that re-run change nothing else.
 */
async function requeueUnreadable(supabase: SupabaseClient, ownerId: string, modelOn: boolean) {
  const sources = check<{ id: string; raw: SourceRaw | null }[]>(
    await supabase
      .from("sources")
      .select("id, raw")
      .eq("owner_id", ownerId)
      .eq("kind", "email")
      .in("raw->parsed->>kind", ["unreadable", "receipt"]),
    "read unreadable emails",
  );
  const stale = sources
    .filter((s) => {
      const note = s.raw?.parsed;
      if ((note?.version ?? 0) < PARSER_VERSION) return true;
      return modelOn && note?.kind === "unreadable" && note.waiting === true;
    })
    .map((s) => s.id);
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
