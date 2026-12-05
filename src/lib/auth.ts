import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "./supabase/server";

export type Owner = { id: string; email: string | null };

/**
 * Data access layer entry point: the verified signed-in owner, or a redirect
 * to sign-in. Every server read and Server Action goes through this, in
 * addition to the proxy check and row-level security in the database.
 */
export async function requireOwner(): Promise<Owner> {
  // Personal data is always read at request time; the auth client reads the clock.
  await io();
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/sign-in");

  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) redirect("/sign-in");

  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
}

/** Only allow same-site relative paths as post-sign-in destinations. */
export function safeNextPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
