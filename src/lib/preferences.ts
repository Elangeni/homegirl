import "server-only";
import { requireOwner } from "./auth";
import { createSupabaseServerClient } from "./supabase/server";

/** A saved preference, or null. Missing table or row both read as "not set". */
export async function getPreference<T>(key: string): Promise<T | null> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.from("preferences").select("value").eq("key", key).maybeSingle();
  if (error || !data) return null;
  return data.value as T;
}

export async function setPreference(key: string, value: unknown): Promise<void> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return;
  const { error } = await supabase
    .from("preferences")
    .upsert({ owner_id: owner.id, key, value }, { onConflict: "owner_id,key" });
  if (error) throw new Error(`Couldn't save the preference: ${error.message}`);
}
