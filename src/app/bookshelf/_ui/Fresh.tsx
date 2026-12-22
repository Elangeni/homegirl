"use client";

import { createContext, Fragment, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const Saved = createContext<() => void>(() => {});

/** For a form inside Fresh to say it has been saved. */
export const useSaved = () => useContext(Saved);

/**
 * Starts a form over once it's been saved and left. Next.js keeps visited pages mounted but
 * hidden, so without this a saved form comes back still holding what was saved (its picture,
 * its record's id). A form left unsaved keeps what was typed.
 */
export function Fresh({ children }: { children: ReactNode }) {
  const [round, setRound] = useState(0);
  const saved = useRef(false);
  const markSaved = useCallback(() => {
    saved.current = true;
  }, []);
  // Runs when the page is hidden as well as when it's removed.
  useLayoutEffect(
    () => () => {
      if (!saved.current) return;
      saved.current = false;
      setRound((n) => n + 1);
    },
    [],
  );
  return (
    <Saved value={markSaved}>
      <Fragment key={round}>{children}</Fragment>
    </Saved>
  );
}
