"use client";

import { useCallback, useState, useTransition } from "react";
import type { Outcome } from "@/lib/outcome";

/** Runs a server action: whether it's working, what went wrong, and what to do when it worked. */
export function useAct() {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(<T,>(work: () => Promise<Outcome<T>>, done?: (value: T) => void) => {
    setError(null);
    start(async () => {
      let result: Outcome<T>;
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
