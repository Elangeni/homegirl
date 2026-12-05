"use client";

import { useOptimistic, useTransition } from "react";
import { setFavorite } from "./actions";
import styles from "./page.module.css";

/** Star toggle; updates at once and settles when the server answers. */
export function FavoriteButton({ patternId, favorite, name }: { patternId: string; favorite: boolean; name: string }) {
  const [shown, setShown] = useOptimistic(favorite);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      className={styles.favorite}
      aria-pressed={shown}
      aria-label={shown ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
      onClick={() =>
        start(async () => {
          setShown(!shown);
          await setFavorite(patternId, !shown);
        })
      }
    >
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"
          fill={shown ? "var(--accent)" : "none"}
          stroke="var(--ink)"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
