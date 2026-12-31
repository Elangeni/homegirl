import { hasCronSecret } from "@/lib/cron";
import { syncSheet } from "@/lib/bookshelf/sheet/sync";
import { createSupabaseJobClient, ownerJobClient, soleOwnerId } from "@/lib/supabase/admin";

// The Bookshelf's daily sync (vercel.json): reads the owner's Google Sheet, if they set one
// up. How it went is shown on Import & export. Returns counts only.
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!hasCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const admin = createSupabaseJobClient();
  if (!admin) return Response.json({ error: "SUPABASE_SECRET_KEY isn't set" }, { status: 503 });
  try {
    const ownerId = await soleOwnerId(admin);
    // Most days there's a sheet; without one, don't sign in at all.
    const { data: sheet, error } = await admin.from("book_sheets").select("owner_id").eq("owner_id", ownerId).maybeSingle();
    if (error) throw new Error(`Couldn't read the sheet settings: ${error.message}`);
    if (!sheet) return Response.json({ ok: true, status: "no sheet" });
    const { supabase, done } = await ownerJobClient(admin, ownerId);
    try {
      const result = await syncSheet(supabase, ownerId, { budgetMs: 230_000 });
      if (!result.ok) return Response.json({ ok: false, error: result.error }, { status: 500 });
      const r = result.value?.report;
      return Response.json({ ok: true, status: result.value?.status, added: r?.added, updated: r?.updated, unchanged: r?.unchanged, attention: r?.attention.length, remaining: r?.remaining });
    } finally {
      await done();
    }
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}
