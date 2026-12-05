"use server";

import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PasswordState = { error?: string };

export async function updatePassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  await requireOwner();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password.length < 12) return { error: "Use at least 12 characters." };
  if (password !== confirm) return { error: "The two passwords don’t match." };

  const supabase = await createSupabaseServerClient();
  const { error } = (await supabase?.auth.updateUser({ password })) ?? { error: true };
  if (error) return { error: "Couldn’t save the new password. Request a fresh reset link and try again." };

  redirect("/");
}
