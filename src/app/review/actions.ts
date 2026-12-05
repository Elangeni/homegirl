"use server";

import { refresh } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { resolveReviewItem, type ReviewAction } from "@/lib/review/resolve";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ResolveState = { status: "idle" } | { status: "done"; note?: string } | { status: "error"; message: string };

const ACTIONS = new Set<ReviewAction>(["accept", "edit", "dismiss"]);

/** Accepts, edits or dismisses one review item. Bound to the item on the page. */
export async function resolveItem(itemId: string, _prev: ResolveState, formData: FormData): Promise<ResolveState> {
  const owner = await requireOwner();
  const action = formData.get("action") as ReviewAction;
  if (!ACTIONS.has(action)) return { status: "error", message: "Choose accept, edit or dismiss." };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error", message: "Supabase isn't connected." };
  try {
    const result = await resolveReviewItem(supabase, owner.id, itemId, action, formData.get("value"));
    if (!result.ok) return { status: "error", message: result.error };
    refresh();
    return { status: "done", note: result.note };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Something went wrong." };
  }
}
