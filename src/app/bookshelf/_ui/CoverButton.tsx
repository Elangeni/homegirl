"use client";

import { useId } from "react";
import { shrinkUpload } from "@/ui/shrinkUpload";
import { uploadCover } from "../actions";
import styles from "./BookForm.module.css";
import { FormError } from "./fields";
import { useAct } from "@/ui/useAct";

/** Adds or changes a book's cover in one step, without opening the whole form. */
export function CoverButton({ id, has }: { id: string; has: boolean }) {
  const input = useId();
  const { busy, error, run } = useAct();
  return (
    <div className={styles.coverButton}>
      <input
        id={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="visually-hidden"
        disabled={busy}
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = "";
          if (!chosen) return;
          run(async () => {
            const form = new FormData();
            form.set("cover", chosen);
            return uploadCover("book", id, await shrinkUpload(form, "cover"));
          });
        }}
      />
      <label htmlFor={input} className={styles.fileButton}>
        {busy ? "Saving the cover…" : has ? "Change cover" : "Add a cover"}
      </label>
      <FormError>{error}</FormError>
    </div>
  );
}
