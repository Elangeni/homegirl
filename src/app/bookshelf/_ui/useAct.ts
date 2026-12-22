"use client";

import { useCallback, useState, useTransition } from "react";
import type { Result } from "@/lib/bookshelf/write";

/** Runs a server action: whether it's working, what went wrong, and what to do when it worked. */
export function useAct() {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(<T,>(work: () => Promise<Result<T>>, done?: (value: T) => void) => {
    setError(null);
    start(async () => {
      let result: Result<T>;
      try {
        result = await work();
      } catch {
        result = { ok: false, error: "Couldn’t reach Homegirl. Check your connection and try again." };
      }
      start(() => {
        if (result.ok) done?.(result.value);
        else setError(result.error);
      });
    });
  }, []);
  return { busy, error, run, setError };
}
