"use client";

import { useRouter } from "next/navigation";
import { Confirm } from "@/ui/Confirm";
import { useAct } from "@/ui/useAct";
import { removePattern } from "./actions";
import styles from "./detail.module.css";

/** Deletes the pattern after asking, saying what goes and what stays. */
export function DeletePattern({ patternId, name, projects }: { patternId: string; name: string; projects: number }) {
  const router = useRouter();
  const { busy, error, run } = useAct();
  const kept =
    projects === 0
      ? ""
      : projects === 1
        ? " The project that uses it stays, with its own notes and photo, but won’t have this pattern attached."
        : ` The ${projects} projects that use it stay, with their own notes and photos, but won’t have this pattern attached.`;
  return (
    <div className={styles.section}>
      <Confirm
        label="Delete pattern"
        busy={busy}
        question={`Delete “${name}” from your library, with its details, images, rating and review?${kept} This can’t be undone.`}
        onYes={() => run(() => removePattern(patternId), () => router.replace("/patterns"))}
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
