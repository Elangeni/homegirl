"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { INSTALLMENT_KINDS, findDuplicates, type InstallmentKind, type Matchable, type ReadingStatus } from "@/lib/bookshelf/model";
import type { Vocabulary } from "@/lib/bookshelf/server";
import type { BookDraft } from "@/lib/bookshelf/write";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { shrinkUpload } from "@/ui/shrinkUpload";
import { TextField } from "@/ui/TextField";
import { addBook, editBook, removeCover, uploadCover } from "../actions";
import styles from "./BookForm.module.css";
import { Cover } from "./Cover";
import { FormError, PartialDate, Radios, Select, Tags, TextArea, num } from "./fields";
import forms from "./forms.module.css";
import { useSaved } from "./Fresh";
import { StarInput } from "@/ui/StarInput";
import { useAct } from "@/ui/useAct";

export type ShelfEntry = Matchable & { title: string; authors: string[] };
const PLACES = [
  { value: "want", label: "Want to read" },
  { value: "reading", label: "Reading it now" },
  { value: "finished", label: "Finished it" },
  { value: "dnf", label: "Didn’t finish it" },
  { value: "shelf", label: "Just add it" },
];

type BookFormProps = {
  vocabulary: Vocabulary;
  shelf: ShelfEntry[];
  /** What the form starts with: the book being edited, or details that were looked up. */
  start?: BookDraft;
  /** Editing this book. Without it, the form adds one. */
  editing?: { id: string; cover: string | null };
  /** Looked-up cover to fetch when the book is saved. */
  coverFrom?: string | null;
  place?: string;
  onBack?: () => void;
};

export function BookForm({ vocabulary, shelf, start, editing, coverFrom = null, place: firstPlace = "want", onBack }: BookFormProps) {
  const router = useRouter();
  const markSaved = useSaved();
  const { busy, error, run, setError } = useAct();
  const [id] = useState(() => editing?.id ?? crypto.randomUUID());
  const [readingId] = useState(() => crypto.randomUUID());
  const [v, setV] = useState(() => ({
    title: start?.title ?? "",
    subtitle: start?.subtitle ?? "",
    authors: start?.authors ?? [],
    description: start?.description ?? "",
    isbn: start?.isbn ?? "",
    published: start?.published ?? null,
    pageCount: start?.pageCount ? String(start.pageCount) : "",
    genres: start?.genres ?? [],
    primaryGenre: start?.primaryGenre ?? start?.genres?.[0] ?? "",
    subgenres: start?.subgenres ?? [],
    tropes: start?.tropes ?? [],
    moods: start?.moods ?? [],
    links: start?.links ?? [],
    series: (start?.series ?? []).map((s) => ({ name: s.name, number: s.number == null ? "" : String(s.number), kind: (s.kind ?? "main") as InstallmentKind })),
  }));
  const set = <K extends keyof typeof v>(key: K, value: (typeof v)[K]) => setV((now) => ({ ...now, [key]: value }));
  const [place, setPlace] = useState(firstPlace);
  const [rating, setRating] = useState<number | null>(null);
  const [endedOn, setEndedOn] = useState<string | null>(null);
  const [review, setReview] = useState("");
  const file = useRef<HTMLInputElement>(null);
  // Another book's form can still be on the page, hidden, so ids can't be fixed names.
  const uid = useId();
  const [preview, setPreview] = useState<string | null>(null);
  const [coverGone, setCoverGone] = useState(false);

  const twins = v.title.trim() ? findDuplicates({ id: editing?.id, title: v.title, author: v.authors[0], isbn: v.isbn, provider: start?.provider, providerKey: start?.providerKey }, shelf) : [];
  const cover = preview ?? (coverGone ? null : (editing?.cover ?? coverFrom));

  const draft = (): BookDraft => ({
    title: v.title,
    subtitle: v.subtitle,
    authors: v.authors,
    description: v.description,
    isbn: v.isbn,
    published: v.published,
    pageCount: v.pageCount.trim() ? (num(v.pageCount) ?? -1) : null,
    genres: v.genres,
    primaryGenre: v.genres.includes(v.primaryGenre) ? v.primaryGenre : (v.genres[0] ?? null),
    subgenres: v.subgenres,
    tropes: v.tropes,
    moods: v.moods,
    links: v.links.filter((l) => l.url.trim()),
    series: v.series.filter((s) => s.name.trim()).map((s) => ({ ...s, number: num(s.number) })),
    ...(start?.provider ? { provider: start.provider, providerKey: start.providerKey } : {}),
  });

  async function saveCover(bookId: string) {
    const chosen = file.current?.files?.[0];
    if (chosen) {
      const form = new FormData();
      form.set("cover", chosen);
      return uploadCover("book", bookId, await shrinkUpload(form, "cover"));
    }
    if (editing && coverGone) return removeCover("book", bookId);
    return null;
  }

  const save = () =>
    run(
      async () => {
        const result = editing
          ? await editBook(id, draft())
          : await addBook({
              id,
              draft: draft(),
              prefill: start ?? null,
              coverFrom: preview || coverGone ? null : coverFrom,
              tbr: place === "want",
              reading:
                place === "want" || place === "shelf"
                  ? null
                  : { id: readingId, draft: { status: place as ReadingStatus, ...(place === "finished" || place === "dnf" ? { endedOn, rating, review } : {}) } },
            });
        if (!result.ok) return result;
        const image = await saveCover(result.value);
        // The book is safe even when its picture isn't; say so instead of starting over.
        return image && !image.ok ? { ok: false as const, error: `The book is saved, but its cover isn’t: ${image.error}` } : result;
      },
      (saved) => {
        markSaved();
        router.push(`/bookshelf/books/${saved}`);
      },
    );

  return (
    <form
      className={styles.layout}
      onSubmit={(e) => {
        e.preventDefault();
        if (!v.title.trim()) setError("Give the book a title.");
        else save();
      }}
    >
      <div className={styles.coverSide}>
        <div className={styles.coverBox}>
          <Cover book={{ id, title: v.title || "Untitled", authors: v.authors, cover }} alt="Cover preview" eager />
        </div>
        <input
          ref={file}
          id={`${uid}cover`}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="visually-hidden"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            if (preview) URL.revokeObjectURL(preview);
            setPreview(chosen ? URL.createObjectURL(chosen) : null);
          }}
        />
        <label htmlFor={`${uid}cover`} className={styles.fileButton}>
          {cover ? "Use a different cover" : "Add a cover"}
        </label>
        {cover ? (
          <button
            type="button"
            className={forms.textButton}
            onClick={() => {
              if (file.current) file.current.value = "";
              setPreview(null);
              setCoverGone(true);
            }}
          >
            No cover
          </button>
        ) : null}
      </div>

      <div className={forms.form}>
        {twins.length ? (
          <Notice tone="attention" title={editing ? "Another book on your shelf looks the same" : "This may already be on your shelf"}>
            {twins.slice(0, 3).map((t, i) => (
              <span key={t.id}>
                {i ? ", " : ""}
                <Link href={`/bookshelf/books/${t.id}`} className={styles.link}>
                  {t.title}
                </Link>
                {t.authors[0] ? ` by ${t.authors[0]}` : ""}
              </span>
            ))}
            {editing ? "." : ". To record reading it again, open it instead. You can still add this one."}
          </Notice>
        ) : null}
        <TextField label="Title" value={v.title} onChange={(e) => set("title", e.target.value)} autoComplete="off" />
        <Tags label="Author" hint="add as many as it has" value={v.authors} onChange={(x) => set("authors", x)} suggestions={vocabulary.authors} />

        {editing ? null : (
          <>
            <Radios label="Where does it go?" value={place} options={PLACES} onChange={setPlace} />
            {place === "finished" || place === "dnf" ? (
              <div className={styles.inset}>
                <PartialDate label={place === "dnf" ? "Stopped on (optional)" : "Finished on (optional)"} value={endedOn} onChange={setEndedOn} today />
                <StarInput value={rating} onChange={setRating} />
                <TextArea label="Thoughts" hint="optional" value={review} onChange={(e) => setReview(e.target.value)} />
              </div>
            ) : null}
          </>
        )}

        <Tags label="Genres" value={v.genres} onChange={(x) => set("genres", x)} suggestions={vocabulary.genre} />
        {v.genres.length > 1 ? <Select label="Main genre" options={v.genres.map((g) => ({ value: g, label: g }))} value={v.genres.includes(v.primaryGenre) ? v.primaryGenre : v.genres[0]} onChange={(x) => set("primaryGenre", x)} /> : null}
        <Tags label="Subgenres" value={v.subgenres} onChange={(x) => set("subgenres", x)} suggestions={vocabulary.subgenre} />
        <Tags label="Tropes and themes" value={v.tropes} onChange={(x) => set("tropes", x)} suggestions={vocabulary.trope} />
        <Tags label="Moods" hint="what you’d reach for it for" value={v.moods} onChange={(x) => set("moods", x)} suggestions={vocabulary.mood} />

        <fieldset className={styles.rows}>
          <legend>Series</legend>
          {v.series.map((s, i) => {
            const put = (part: Partial<typeof s>) => set("series", v.series.map((x, j) => (j === i ? { ...x, ...part } : x)));
            return (
              <div key={i} className={styles.seriesRow}>
                <TextField label="Series name" list={`${uid}series`} value={s.name} onChange={(e) => put({ name: e.target.value })} />
                <TextField label="Number" inputMode="decimal" value={s.number} onChange={(e) => put({ number: e.target.value })} />
                <Select label="Kind" options={INSTALLMENT_KINDS} value={s.kind} onChange={(x) => put({ kind: x as InstallmentKind })} />
                <button type="button" className={forms.textButton} onClick={() => set("series", v.series.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            );
          })}
          <datalist id={`${uid}series`}>
            {vocabulary.series.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <button type="button" className={forms.textButton} onClick={() => set("series", [...v.series, { name: "", number: "", kind: "main" }])}>
            {v.series.length ? "Add another series" : "It’s part of a series"}
          </button>
        </fieldset>

        <details className={forms.more} open={Boolean(editing || start) || undefined}>
          <summary>Description, pages, ISBN and links</summary>
          <div className={forms.form}>
            <TextField label="Subtitle" value={v.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
            <TextArea label="Description" rows={6} value={v.description} onChange={(e) => set("description", e.target.value)} />
            <div className={forms.pair}>
              <PartialDate label="Published" value={v.published} onChange={(x) => set("published", x)} />
              <TextField label="Pages" inputMode="numeric" value={v.pageCount} onChange={(e) => set("pageCount", e.target.value)} />
            </div>
            <TextField label="ISBN" value={v.isbn} onChange={(e) => set("isbn", e.target.value)} />
            <fieldset className={styles.rows}>
              <legend>Links</legend>
              {v.links.map((l, i) => {
                const put = (part: Partial<typeof l>) => set("links", v.links.map((x, j) => (j === i ? { ...x, ...part } : x)));
                return (
                  <div key={i} className={styles.linkRow}>
                    <TextField label="Name" value={l.label} onChange={(e) => put({ label: e.target.value })} />
                    <TextField label="Address" type="url" placeholder="https://" value={l.url} onChange={(e) => put({ url: e.target.value })} />
                    <button type="button" className={forms.textButton} onClick={() => set("links", v.links.filter((_, j) => j !== i))}>
                      Remove
                    </button>
                  </div>
                );
              })}
              <button type="button" className={forms.textButton} onClick={() => set("links", [...v.links, { label: "", url: "" }])}>
                Add a link
              </button>
            </fieldset>
          </div>
        </details>

        <FormError>{error}</FormError>
        <div className={forms.actions}>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : editing ? "Save changes" : twins.length ? "Add it anyway" : "Add to my shelf"}
          </Button>
          <Button variant="quiet" onClick={() => (onBack ? onBack() : router.back())}>
            {onBack ? "Back to results" : "Cancel"}
          </Button>
        </div>
      </div>
    </form>
  );
}
