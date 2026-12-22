import { hasCronSecret } from "@/lib/cron";
import { runNightly } from "@/lib/intake/nightly";
import { createSupabaseJobClient, soleOwnerId } from "@/lib/supabase/admin";

// The nightly run (vercel.json): covers and details for patterns already in the library.
// It never adds patterns. Returns counts only.
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!hasCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const supabase = createSupabaseJobClient();
  if (!supabase) return Response.json({ error: "SUPABASE_SECRET_KEY isn't set" }, { status: 503 });
  try {
    const ownerId = await soleOwnerId(supabase);
    const result = await runNightly(supabase, ownerId, {
      budgetMs: 240_000,
      resendKey: process.env.RESEND_API_KEY,
      alertFrom: process.env.HOMEGIRL_ALERT_FROM,
    });
    return Response.json({ ok: result.status === "done", status: result.status, summary: result.summary }, { status: result.status === "done" ? 200 : 500 });
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}
