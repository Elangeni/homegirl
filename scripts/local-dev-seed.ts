// Local development only: creates the test owner on a local Supabase stack
// (`supabase start`) and optionally imports a seed catalog CSV through the real
// import code. Refuses to run against anything but localhost.
//
//   node --env-file=.env.local scripts/local-dev-seed.ts [path/to/catalog.csv]
//
// Test sign-in: owner@homegirl.test / local-dev-only-password
import { registerHooks } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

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
const { planSeedImport } = await import("../src/lib/seed/plan.ts");
const { writeSeedImport } = await import("../src/lib/seed/write.ts");

export const LOCAL_OWNER = { email: "owner@homegirl.test", password: "local-dev-only-password" };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  console.error("Refusing: NEXT_PUBLIC_SUPABASE_URL isn't a local stack.");
  process.exit(1);
}
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const created = await admin.auth.admin.createUser({ ...LOCAL_OWNER, email_confirm: true });
if (created.error && !/already/i.test(created.error.message)) throw created.error;

const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
const signedIn = await client.auth.signInWithPassword(LOCAL_OWNER);
if (signedIn.error) throw signedIn.error;
console.log("Test owner ready.");

const csv = process.argv[2];
if (csv) {
  const text = readFileSync(csv, "utf8");
  const plan = planSeedImport(text, createHash("sha256").update(text).digest("hex").slice(0, 16));
  if (plan.problems.length) throw new Error(plan.problems.join("\n"));
  const summary = await writeSeedImport(client, signedIn.data.user.id, plan);
  console.log("Imported:", JSON.stringify(summary));
}
