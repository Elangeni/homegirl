// Runs the enrichment backfill from a terminal, using the same code as the Sources
// button and the daily schedule. Safe to stop and rerun: progress lives in the database.
//
//   SUPABASE_URL=… SUPABASE_SECRET_KEY=… node scripts/enrich-backfill.ts [--limit 20] [--batch 10] [--per-designer 2]
//
// The secret key bypasses row-level security; the script scopes every write to the
// single owner account. Never commit the key. Prints counts only, no personal data.
import { registerHooks } from "node:module";

// The app's modules use extensionless imports (bundler style); resolve them to .ts here.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const { createClient } = await import("@supabase/supabase-js");
const { enrichBatch, recordedBatch } = await import("../src/lib/enrich/run.ts");

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const limit = arg("limit", Infinity);
const batch = arg("batch", 15);
const perDesigner = arg("per-designer", Infinity);

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: users, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 2 });
if (error || users.users.length !== 1) {
  console.error(error ? error.message : `Expected exactly one account, found ${users.users.length}.`);
  process.exit(1);
}
const ownerId = users.users[0].id;

// Record runs when the enrichment_runs table exists; otherwise run without a record.
const probe = await supabase.from("enrichment_runs").select("id").limit(1);
const run = probe.error
  ? (opts: { maxPatterns: number }) => enrichBatch(supabase, ownerId, { budgetMs: 120_000, maxPerDesigner: perDesigner, ...opts })
  : (opts: { maxPatterns: number }) => recordedBatch(supabase, ownerId, "backfill", { budgetMs: 120_000, maxPerDesigner: perDesigner, ...opts });
if (probe.error) console.log("enrichment_runs table not found; running without run records.");

let done = 0;
const totals: Record<string, number> = {};
for (;;) {
  const s = await run({ maxPatterns: Math.min(batch, limit - done) });
  done += s.processed;
  for (const [k, v] of Object.entries(s)) if (typeof v === "number" && k !== "remaining") totals[k] = (totals[k] ?? 0) + v;
  const blocked = Object.keys(s.blocked);
  console.log(
    `batch: ${s.processed} looked up, ${s.matched} matched, ${s.covers} covers, ${s.lineDrawings} line drawings, ` +
      `${s.notFound} not found, ${s.suggested} suggested, ${s.imageFailures} image failures, ${s.remaining} remaining` +
      (blocked.length ? `; refused: ${blocked.join(", ")}` : ""),
  );
  if (s.processed === 0 || s.remaining === 0 || done >= limit) break;
}
console.log("totals:", JSON.stringify(totals));
