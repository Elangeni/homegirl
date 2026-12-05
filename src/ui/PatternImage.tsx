"use client";

import { useState } from "react";
import styles from "./PatternImage.module.css";

export type ImageCandidate = { src: string; alt: string };

type Props = {
  /** Verified images, best first (cover, then line drawing). */
  images: ImageCandidate[];
  /** Category illustration, then the generic one; shown only when no verified image loads. */
  fallbacks: ImageCandidate[];
  size?: "thumb" | "card";
  /** Say plainly that a fallback is a generic illustration, not this pattern. */
  labelFallback?: boolean;
};

/**
 * A pattern's image in a fixed 3:4 box, so nothing shifts while it loads. Tries each
 * verified image, then the illustrations, moving on when a load fails.
 */
export function PatternImage({ images, fallbacks, size = "thumb", labelFallback = false }: Props) {
  const all = [...images, ...fallbacks];
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const current = all.find((c) => !failed.has(c.src));
  const isFallback = current ? !images.some((i) => i.src === current.src) : true;

  return (
    <div className={`${styles.box} ${styles[size]} ${isFallback ? styles.fallback : ""}`}>
      {current ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={current.src}
          className={isFallback ? styles.art : styles.photo}
          src={current.src}
          alt={current.alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed((prev) => new Set(prev).add(current.src))}
        />
      ) : null}
      {isFallback && labelFallback ? <span className={styles.tag}>Illustration</span> : null}
    </div>
  );
}
