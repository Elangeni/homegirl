"use server";

import { refresh } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { LIBRARY_PREFS_KEY, type BrowsePrefs } from "@/lib/library/browse";
import { setPreference } from "@/lib/preferences";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
