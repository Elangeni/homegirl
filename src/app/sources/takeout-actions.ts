"use server";

import { requireOwner } from "@/lib/auth";
import type { InboundMessage } from "@/lib/intake/message";
import { recordTakeout } from "@/lib/intake/pipeline";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type TakeoutBatchResult = { ok: true; added: number; alreadyHad: number } | { ok: false; message: string };

const MAX_BATCH = 40;
const MAX_FIELD = 2_000_000;

const isMessage = (m: unknown): m is InboundMessage => {
  const v = m as Record<string, unknown>;
  return (
    typeof v?.messageId === "string" &&
    typeof v.from === "string" &&
    typeof v.subject === "string" &&
    typeof v.receivedAt === "string" &&
    (v.text === null || (typeof v.text === "string" && v.text.length <= MAX_FIELD)) &&
    (v.html === null || (typeof v.html === "string" && v.html.length <= MAX_FIELD)) &&
    (v.fromName === null || typeof v.fromName === "string")
  );
};

/** Keeps a batch of emails read from a Takeout mailbox in the browser; the nightly run reads them. */
export async function importTakeoutBatch(messages: unknown[]): Promise<TakeoutBatchResult> {
  const owner = await requireOwner();
  if (!Array.isArray(messages) || messages.length > MAX_BATCH || !messages.every(isMessage)) {
    return { ok: false, message: "That batch didn’t look like emails." };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase isn't connected." };
  let added = 0;
  let alreadyHad = 0;
  try {
    for (const m of messages) {
      if ((await recordTakeout(supabase, owner.id, m)) === "added") added++;
      else alreadyHad++;
    }
    return { ok: true, added, alreadyHad };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Something went wrong." };
  }
}
