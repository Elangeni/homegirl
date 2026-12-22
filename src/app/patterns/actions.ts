"use server";

import { refresh } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createPattern } from "@/lib/library/edit";
import { LIBRARY_PREFS_KEY, type BrowsePrefs } from "@/lib/library/browse";
import { setPreference } from "@/lib/preferences";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AddPatternState =
  | { status: "idle" }
  | { status: "added"; id: string; name: string; warning?: string }
  | { status: "error"; message: string; existingId?: string };

/** Uploads travel in the request body, which Vercel caps. The form shrinks larger photos first. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Adds a pattern to the library. It never makes a project or touches a window. */
export async function addPattern(formData: FormData): Promise<AddPatternState> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error", message: "Supabase isn't connected." };
  const file = formData.get("cover");
  const cover = file instanceof File && file.size > 0 ? file : null;
  if (cover && cover.size > MAX_UPLOAD_BYTES) return { status: "error", message: "Images can be up to 4 MB." };
  try {
    const result = await createPattern(supabase, owner.id, {
      id: formData.get("id"),
      name: formData.get("name"),
      designer: formData.get("designer"),
      craft: formData.get("craft"),
      category: formData.get("category"),
      audience: formData.get("audience"),
      productUrl: formData.get("productUrl"),
      cover: cover ? { bytes: await cover.arrayBuffer(), type: cover.type } : null,
    });
    if (!result.ok) return { status: "error", message: result.error, existingId: result.existingId };
    refresh();
    return { status: "added", id: result.id, name: String(formData.get("name")).trim(), warning: result.warning };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Something went wrong." };
  }
}

/** Marks or unmarks a favorite. */
export async function setFavorite(patternId: string, favorite: boolean): Promise<{ ok: boolean }> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false };
  const { error } = await supabase.from("patterns").update({ favorite }).eq("id", patternId);
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

/** Remembers view, image mode and sort, so every device opens the library the same way. */
export async function saveLibraryPrefs(prefs: BrowsePrefs): Promise<void> {
  const clean: BrowsePrefs = {};
  if (prefs.view === "grid" || prefs.view === "list") clean.view = prefs.view;
  if (prefs.image === "cover" || prefs.image === "drawing") clean.image = prefs.image;
  if (prefs.sort && ["name", "designer", "acquired", "added"].includes(prefs.sort)) clean.sort = prefs.sort;
  try {
    await setPreference(LIBRARY_PREFS_KEY, clean);
  } catch {
    // Preferences are a convenience; the page works without them.
  }
}
