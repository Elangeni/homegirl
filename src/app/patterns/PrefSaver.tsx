"use client";

import { useEffect } from "react";
import type { BrowsePrefs } from "@/lib/library/browse";
import { saveLibraryPrefs } from "./actions";

/** Saves view, image mode and sort when they differ from what's stored. Renders nothing. */
export function PrefSaver({ current, saved }: { current: Required<BrowsePrefs>; saved: BrowsePrefs }) {
  const { view, image, sort } = current;
  const changed = view !== saved.view || image !== saved.image || sort !== saved.sort;
  useEffect(() => {
    if (changed) void saveLibraryPrefs({ view, image, sort });
  }, [changed, view, image, sort]);
  return null;
}
