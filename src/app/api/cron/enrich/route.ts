import { hasCronSecret } from "@/lib/cron";
import { recordedBatch } from "@/lib/enrich/run";
import { createSupabaseJobClient, soleOwnerId } from "@/lib/supabase/admin";

// Daily enrichment (vercel.json). Runs batches until the library is done or the time
// budget is spent; the next day carries on. Returns counts only, never personal data.
export const maxDuration = 300;
const BUDGET_MS = 240_000;

export async function GET(request: Request) {
  if (!hasCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const supabase = createSupabaseJobClient();
  if (!supabase) return Response.json({ error: "SUPABASE_SECRET_KEY isn't set" }, { status: 503 });

  const started = Date.now();
  const totals = { batches: 0, processed: 0, covers: 0, remaining: null as number | null, blocked: [] as string[] };
  try {
    const ownerId = await soleOwnerId(supabase);
    while (Date.now() - started < BUDGET_MS) {
      const s = await recordedBatch(supabase, ownerId, "scheduled", { budgetMs: 40_000, maxPatterns: 15 });
      totals.batches += 1;
      totals.processed += s.processed;
      totals.covers += s.covers;
      totals.remaining = s.remaining;
      totals.blocked = [...new Set([...totals.blocked, ...Object.keys(s.blocked)])];
      if (s.remaining === 0 || s.processed === 0) break;
    }
    return Response.json({ ok: true, ...totals });
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "Failed", ...totals }, { status: 500 });
  }
}
