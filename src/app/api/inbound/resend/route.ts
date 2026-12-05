import { after } from "next/server";
import { capFromEnv, modelCallFromEnv } from "@/lib/intake/fallback";
import { processIntake, recordInbound, type ReceivedEvent } from "@/lib/intake/pipeline";
import { verifySvix } from "@/lib/intake/svix";
import { createSupabaseJobClient, soleOwnerId } from "@/lib/supabase/admin";

export const maxDuration = 60;
const MAX_BODY = 256 * 1024; // the webhook carries metadata only

/**
 * Resend's email.received webhook. Verifies the Svix signature (and the five-minute
 * replay window) before reading anything, records the email as a source with its
 * first job, answers at once, then tries to process it. The nightly run picks up
 * anything this misses, so a slow or failed attempt here loses nothing.
 */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return Response.json({ error: "Too large" }, { status: 413 });
  const body = await request.text();
  if (body.length > MAX_BODY) return Response.json({ error: "Too large" }, { status: 413 });
  const verified = verifySvix(
    {
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature"),
    },
    body,
    process.env.RESEND_WEBHOOK_SECRET,
  );
  if (!verified.ok) {
    return Response.json({ error: "Not allowed" }, { status: verified.reason === "bad_secret" ? 503 : 401 });
  }

  let event: { type?: string; data?: ReceivedEvent };
  try {
    event = JSON.parse(body);
  } catch {
    return Response.json({ error: "Not JSON" }, { status: 400 });
  }
  if (event.type !== "email.received" || !event.data?.email_id) return Response.json({ ok: true, ignored: event.type ?? null });

  const supabase = createSupabaseJobClient();
  if (!supabase) return Response.json({ error: "Not configured" }, { status: 503 }); // Resend retries later
  const ownerId = await soleOwnerId(supabase);
  const sourceId = await recordInbound(supabase, ownerId, event.data);

  after(async () => {
    await processIntake(supabase, ownerId, {
      budgetMs: 40_000,
      resendKey: process.env.RESEND_API_KEY,
      sourceIds: [sourceId],
      modelCall: modelCallFromEnv(),
      capUsd: capFromEnv(),
    }).catch(
      () => undefined, // the nightly run retries
    );
  });
  return Response.json({ ok: true });
}
