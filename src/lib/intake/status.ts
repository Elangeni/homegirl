import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { capFromEnv, FALLBACK_MODEL, monthSpend } from "./fallback";
import { PARSERS } from "./parsers";
import type { ParsedNote } from "./pipeline";

export type NightlyRow = {
  id: string;
  status: "running" | "done" | "failed";
  started_at: string;
  finished_at: string | null;
  summary: Record<string, unknown> | null;
  error: string | null;
};

export type IntakeEmail = {
  id: string;
  subject: string | null;
  from: string | null;
  receivedAt: string | null;
  reason: string | null;
};

export type IntakeStatus = {
  /** The address the Gmail filter forwards to; set in the environment once Resend is set up. */
  address: string | null;
  configured: { webhook: boolean; api: boolean };
  recognized: { name: string; description: string }[];
  received: number;
  read: number;
  /** Emails that weren't purchases; forgotten, only counted. */
  ignored: number;
  /** Shipping, delivery and cancellation emails, kept for Deliveries. */
  updates: number;
  waiting: number;
  failed: number;
  unreadable: IntakeEmail[];
  /** The newest Gmail forwarding confirmation, while forwarding may still need confirming. */
  forwarding: { confirmUrl: string | null; code: string | null; receivedAt: string | null } | null;
  lastNightly: NightlyRow | null;
  /** The model fallback: whether it's on, and this month's spend against its cap. */
  model: { on: boolean; name: string; spentUsd: number; capUsd: number };
};

type SourceRow = { id: string; raw: { subject?: string | null; from?: string | null; received_at?: string | null; parsed?: ParsedNote } | null };

/** What the Sources page shows about email intake. Subjects and senders only, never bodies. */
export async function intakeStatus(): Promise<IntakeStatus | null> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const [sources, jobs, nightly] = await Promise.all([
    supabase.from("sources").select("id, raw").eq("kind", "email").order("created_at", { ascending: false }).limit(1000),
    supabase.from("jobs").select("status").in("step", ["fetch", "parse"]).neq("status", "done"),
    supabase.from("nightly_runs").select("id, status, started_at, finished_at, summary, error").order("started_at", { ascending: false }).limit(1),
  ]);
  const rows = (sources.data ?? []) as SourceRow[];
  const email = (r: SourceRow): IntakeEmail => ({
    id: r.id,
    subject: r.raw?.subject ?? null,
    from: r.raw?.from ?? null,
    receivedAt: r.raw?.received_at ?? null,
    reason: r.raw?.parsed?.kind === "unreadable" ? r.raw.parsed.reason : null,
  });
  const forwardingRow = rows.find((r) => r.raw?.parsed?.kind === "gmail_forwarding");
  const forwardingNote = forwardingRow?.raw?.parsed;
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const recent = forwardingRow?.raw?.received_at ? new Date(forwardingRow.raw.received_at).getTime() > weekAgo : false;
  const pending = (jobs.data ?? []) as { status: string }[];

  return {
    address: process.env.HOMEGIRL_INBOUND_ADDRESS?.trim() || null,
    configured: { webhook: Boolean(process.env.RESEND_WEBHOOK_SECRET), api: Boolean(process.env.RESEND_API_KEY) },
    recognized: PARSERS.map((p) => ({ name: p.name, description: p.description })),
    received: rows.length,
    read: rows.filter((r) => r.raw?.parsed?.kind === "receipt").length,
    ignored: rows.filter((r) => r.raw?.parsed?.kind === "ignored").length,
    updates: rows.filter((r) => r.raw?.parsed?.kind === "purchase_update").length,
    waiting: pending.filter((j) => j.status === "pending").length,
    failed: pending.filter((j) => j.status === "failed").length,
    unreadable: rows.filter((r) => r.raw?.parsed?.kind === "unreadable").slice(0, 20).map(email),
    forwarding:
      forwardingNote?.kind === "gmail_forwarding" && recent
        ? { confirmUrl: forwardingNote.confirmUrl, code: forwardingNote.code, receivedAt: forwardingRow!.raw!.received_at ?? null }
        : null,
    lastNightly: ((nightly.data ?? [])[0] as NightlyRow | undefined) ?? null,
    model: {
      on: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      name: FALLBACK_MODEL,
      spentUsd: await monthSpend(supabase, owner.id).catch(() => 0),
      capUsd: capFromEnv(),
    },
  };
}
