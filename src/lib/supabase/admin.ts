import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Client for scheduled jobs that run without a signed-in session (Vercel Cron).
 * Uses SUPABASE_SECRET_KEY, which bypasses row-level security, so every job using it
 * scopes its writes to the single owner explicitly. Never imported by pages.
 * Returns null when the key isn't configured, so jobs fail closed.
 */
export function createSupabaseJobClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** The one Homegirl owner. Refuses to guess when there are several accounts. */
export async function soleOwnerId(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 2 });
  if (error) throw new Error(`Couldn't read the owner account: ${error.message}`);
  if (data.users.length !== 1) throw new Error(`Expected exactly one account, found ${data.users.length}.`);
  return data.users[0].id;
}
