"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type FormState = { status: "idle" | "error" | "sent"; message?: string };

function readEmail(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  return email.includes("@") ? email : null;
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = readEmail(formData);
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    return { status: "error", message: "Enter your email address and password." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: "Homegirl isn’t connected to its database yet." };
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return { status: "error", message: "That email and password don’t match." };
  }

  redirect(safeNextPath(formData.get("next")));
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = readEmail(formData);
  if (!email) {
    return { status: "error", message: "Enter your email address first, then choose Reset password." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: "Homegirl isn’t connected to its database yet." };
  }

  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? "";
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/confirm?next=/auth/update-password`,
  });

  // Same answer either way, so the form doesn't reveal which addresses have accounts.
  return { status: "sent", message: "If that address has an account, a reset link is on its way." };
}
