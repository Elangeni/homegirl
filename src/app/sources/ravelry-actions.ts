"use server";

import { requireOwner } from "@/lib/auth";
import { PoliteFetcher } from "@/lib/enrich/http";
import { RavelryClient, ravelryCredentialsFromEnv } from "@/lib/ravelry/client";
import { syncRavelry, type RavelrySyncSummary } from "@/lib/ravelry/sync";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type RavelrySyncResult = { ok: true; summary: RavelrySyncSummary } | { ok: false; message: string };

/** Files the next few Ravelry library items. The client calls this until nothing is left. */
export async function syncRavelryNow(): Promise<RavelrySyncResult> {
  const owner = await requireOwner();
  const credentials = ravelryCredentialsFromEnv();
  if (!credentials) return { ok: false, message: "Ravelry isn't set up yet (see docs/setup.md)." };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase isn't connected." };
  try {
    const summary = await syncRavelry(supabase, owner.id, {
      client: new RavelryClient(credentials),
      imageFetcher: new PoliteFetcher(),
      budgetMs: 30_000,
    });
    return { ok: true, summary };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Something went wrong." };
  }
}
