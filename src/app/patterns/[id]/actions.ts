"use server";

import { refresh } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { deletePattern, setManualField, setManualImage, type EditResult, type ImageInput, type ImageRole } from "@/lib/library/edit";
import type { PatternReview } from "@/lib/library/review-model";
import { removeReview, saveReview } from "@/lib/library/reviews";
import type { Outcome } from "@/lib/outcome";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type EditState = { status: "idle" } | { status: "saved"; note?: string } | { status: "error"; message: string };

/** Uploads travel in the request body, which Vercel caps; linked images can be larger. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

function toState(result: EditResult): EditState {
  return result.ok ? { status: "saved", note: result.note } : { status: "error", message: result.error };
}

async function run(work: (supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>, ownerId: string) => Promise<EditResult>) {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error", message: "Supabase isn't connected." } as const;
  try {
    const state = toState(await work(supabase, owner.id));
    if (state.status === "saved") refresh();
    return state;
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Something went wrong." } as const;
  }
}

/** Saves one field by hand. Bound to the pattern and field on the page. */
export async function savePatternField(patternId: string, field: string, _prev: EditState, formData: FormData): Promise<EditState> {
  return run((supabase, ownerId) => setManualField(supabase, ownerId, patternId, field, formData.get("value")));
}

/** Sets the cover or line drawing from an uploaded file or a pasted image link, or removes it. */
export async function savePatternImage(patternId: string, role: ImageRole, _prev: EditState, formData: FormData): Promise<EditState> {
  const file = formData.get("file");
  const url = formData.get("url");
  let input: ImageInput;
  if (formData.get("intent") === "remove") {
    input = { kind: "none" };
  } else if (file instanceof File && file.size > 0) {
    if (file.size > MAX_UPLOAD_BYTES) return { status: "error", message: "Uploads can be up to 4 MB. Paste the image's link instead." };
    input = { kind: "file", bytes: await file.arrayBuffer(), type: file.type };
  } else if (typeof url === "string" && url.trim()) {
    input = { kind: "url", url };
  } else {
    return { status: "error", message: "Choose an image file or paste an image link." };
  }
  return run((supabase, ownerId) => setManualImage(supabase, ownerId, patternId, role, input));
}

async function change(work: (supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>, ownerId: string) => Promise<Outcome>): Promise<Outcome> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Supabase isn't connected." };
  try {
    const result = await work(supabase, owner.id);
    if (result.ok) refresh();
    return result;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Something went wrong." };
  }
}

/** Saves the parts of a review that changed, leaving the rest as written. */
export async function savePatternReview(patternId: string, changes: Partial<PatternReview>): Promise<Outcome> {
  return change((s, ownerId) => saveReview(s, ownerId, patternId, changes));
}

export async function removePatternReview(patternId: string): Promise<Outcome> {
  return change((s) => removeReview(s, patternId));
}

/** Deletes a pattern after the page has asked. Projects made from it stay. */
export async function removePattern(patternId: string): Promise<Outcome> {
  return change(async (s) => {
    const result = await deletePattern(s, patternId);
    return result.ok ? { ok: true, value: undefined } : result;
  });
}
