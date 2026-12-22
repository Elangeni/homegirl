"use client";

import { useActionState, useId, useState } from "react";
import type { ImageRole } from "@/lib/library/edit";
import { Button } from "@/ui/Button";
import { PatternImage } from "@/ui/PatternImage";
import { OriginMark, type OriginKind } from "@/ui/OriginMark";
import { shrinkUpload } from "@/ui/shrinkUpload";
import { savePatternImage, type EditState } from "./actions";
import styles from "./detail.module.css";

type Props = {
  patternId: string;
  role: ImageRole;
  imageId: string | null;
  origin: OriginKind | null;
  name: string;
  /** Category illustration shown when there's no image; never stored. */
  fallbackSrc: string;
};

const LABEL: Record<ImageRole, string> = { cover: "Cover", line_drawing: "Line drawing" };

/** A cover or line drawing, replaceable by uploading a file or pasting an image link. */
export function ImageEditor({ patternId, role, imageId, origin, name, fallbackSrc }: Props) {
  const [state, action, pending] = useActionState<EditState, FormData>(
    async (prev, formData) => savePatternImage(patternId, role, prev, await shrinkUpload(formData, "file")),
    { status: "idle" },
  );
  const [openedAt, setOpenedAt] = useState<EditState | null>(null);
  const editing = openedAt !== null && (state === openedAt || state.status !== "saved");
  const fileId = useId();
  const urlId = useId();
  const label = LABEL[role];

  return (
    <figure className={styles.image}>
      {imageId || role === "cover" ? (
        <PatternImage
          images={imageId ? [{ src: `/images/${imageId}`, alt: `${label} of ${name}` }] : []}
          fallbacks={[
            { src: fallbackSrc, alt: "Generic illustration of the category, not this pattern" },
            { src: "/garments/generic.svg", alt: "Generic clothing illustration, not this pattern" },
          ]}
          size="card"
          labelFallback
        />
      ) : null}
      <figcaption className={styles.imageHead}>
        <span>{label}</span>
        {origin ? <OriginMark origin={origin} /> : null}
        {!imageId && role === "line_drawing" ? <span className={styles.blank}>None yet</span> : null}
        {editing ? null : (
          <Button variant="quiet" className={styles.editButton} onClick={() => setOpenedAt(state)}>
            {imageId ? "Change" : "Add"}
          </Button>
        )}
      </figcaption>
      {editing ? (
        <form action={action} className={styles.editForm}>
          <label htmlFor={urlId} className={styles.smallLabel}>
            Paste an image link
          </label>
          <input id={urlId} name="url" type="url" placeholder="https://" className={styles.input} />
          <label htmlFor={fileId} className={styles.smallLabel}>
            or upload a file (JPEG, PNG, WebP or GIF)
          </label>
          <input id={fileId} name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" className={styles.file} />
          <div className={styles.editActions}>
            <Button type="submit" name="intent" value="save" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            {imageId ? (
              <Button type="submit" name="intent" value="remove" variant="quiet" disabled={pending}>
                Remove
              </Button>
            ) : null}
            <Button variant="quiet" onClick={() => setOpenedAt(null)} disabled={pending}>
              Cancel
            </Button>
          </div>
          {state.status === "error" && state !== openedAt ? (
            <p className={styles.error} role="alert">
              {state.message}
            </p>
          ) : null}
        </form>
      ) : null}
      {!editing && state.status === "saved" && state.note ? (
        <p className={styles.note} role="status">
          {state.note}
        </p>
      ) : null}
    </figure>
  );
}
