"use server";

import { requireOwner } from "@/lib/auth";
import { recordedBatch, type BatchSummary } from "@/lib/enrich/run";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type EnrichResult = { ok: true; summary: BatchSummary } | { ok: false; message: string };

/** Enriches the next few patterns. The client calls this repeatedly until nothing is left. */
export async function enrichNextBatch(): Promise<EnrichResult> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase isn't connected." };
  try {
    return { ok: true, summary: await recordedBatch(supabase, owner.id, "manual") };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Something went wrong." };
  }
}
