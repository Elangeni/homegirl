"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { CRAFTS, fieldSpec } from "@/lib/library/fields";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { shrinkUpload } from "@/ui/shrinkUpload";
import { addPattern, type AddPatternState } from "../actions";
import styles from "./new.module.css";

const AUDIENCES = fieldSpec("audience")!.options!;

type Props = {
  designers: string[];
  categories: string[];
  initialName?: string;
  /** Adding from another task: hands the pattern back instead of opening its page. */
  onAdded?: (patternId: string) => void;
  /** That task is still using the pattern it was handed. */
  busy?: boolean;
};

/** Everything for a new library entry on one screen. Only name, designer and craft are needed. */
export function AddPatternForm({ designers, categories, initialName, onAdded, busy = false }: Props) {
  const designerList = useId();
  const categoryList = useId();
  const router = useRouter();
  const [state, setState] = useState<AddPatternState>({ status: "idle" });
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState<string | null>(null);
  // Kept across retries of the same pattern, so a repeated save makes one entry.
  const id = useRef<string | null>(null);

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  function submit(event: FormEvent<HTMLFormElement>) {
    // Submitted by hand rather than with a form action, which would clear every field
    // when something needs fixing.
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    id.current ??= crypto.randomUUID();
    formData.set("id", id.current);
    start(async () => {
      let result: AddPatternState;
      try {
        result = await addPattern(await shrinkUpload(formData, "cover"));
      } catch {
        result = { status: "error", message: "That didn’t go through. Check your connection and try again." };
      }
      if (result.status === "added") {
        id.current = null;
        form.reset();
        setPreview(null);
        if (!result.warning) {
          setState({ status: "idle" });
          if (onAdded) onAdded(result.id);
          else router.push(`/patterns/${result.id}`);
          return;
        }
      }
      setState(result);
    });
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <label className={styles.field}>
        <span>Pattern name</span>
        <input name="name" required defaultValue={initialName} maxLength={200} autoComplete="off" className={styles.input} />
      </label>
      <label className={styles.field}>
        <span>Designer or pattern company</span>
        <input name="designer" required maxLength={200} list={designerList} autoComplete="off" className={styles.input} />
      </label>
      <label className={styles.field}>
        <span>
          Link to the pattern <span className={styles.hint}>(optional)</span>
        </span>
        <input name="productUrl" type="url" inputMode="url" placeholder="https://" className={styles.input} />
      </label>
      <div className={styles.row}>
        <label className={styles.field}>
          <span>Craft</span>
          <select name="craft" defaultValue="sewing" className={styles.input}>
            {CRAFTS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>
            Category <span className={styles.hint}>(optional)</span>
          </span>
          <input name="category" maxLength={100} list={categoryList} autoComplete="off" className={styles.input} />
        </label>
        <label className={styles.field}>
          <span>
            For <span className={styles.hint}>(optional)</span>
          </span>
          <select name="audience" defaultValue="" className={styles.input}>
            <option value="">Not stated</option>
            {AUDIENCES.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.photoRow}>
        <label className={styles.field}>
          <span>
            Cover photo <span className={styles.hint}>(optional)</span>
          </span>
          <input
            name="cover"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className={styles.file}
            onChange={(e) => {
              const file = e.target.files?.[0];
              setPreview(file ? URL.createObjectURL(file) : null);
            }}
          />
        </label>
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="The cover you chose" className={styles.preview} />
        ) : null}
      </div>
      <datalist id={designerList}>
        {designers.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <datalist id={categoryList}>
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className={styles.actions}>
        <Button type="submit" disabled={pending || busy}>
          {pending || busy ? "Adding…" : "Add to library"}
        </Button>
      </div>
      {state.status === "error" ? (
        <p className={styles.error} role="alert">
          {state.message}{" "}
          {!state.existingId ? null : onAdded ? (
            <button type="button" className={styles.linkButton} disabled={busy} onClick={() => onAdded(state.existingId!)}>
              Use that one
            </button>
          ) : (
            <Link href={`/patterns/${state.existingId}`} className={styles.link}>
              Open it
            </Link>
          )}
        </p>
      ) : null}
      {state.status === "added" ? (
        <Notice tone="attention" title={`“${state.name}” is in your library, but its image isn’t`}>
          {state.warning}{" "}
          {onAdded ? (
            <button type="button" className={styles.linkButton} disabled={busy} onClick={() => onAdded(state.id)}>
              Use it anyway, and add the image later
            </button>
          ) : (
            <Link href={`/patterns/${state.id}`} className={styles.link}>
              Open the pattern to try the image again
            </Link>
          )}
        </Notice>
      ) : null}
    </form>
  );
}
