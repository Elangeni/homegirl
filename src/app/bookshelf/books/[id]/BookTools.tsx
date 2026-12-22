"use client";

import { useState } from "react";
import type { Reading } from "@/lib/bookshelf/model";
import type { Match } from "@/lib/bookshelf/providers";
import { Button } from "@/ui/Button";
import { lookUpBooks, refreshDetails, setTbr } from "../../actions";
import { Cover } from "../../_ui/Cover";
import { FormError } from "../../_ui/fields";
import forms from "../../_ui/forms.module.css";
import { ReadingSheet } from "../../_ui/ReadingSheet";
import { Sheet } from "../../_ui/Sheet";
import { useAct } from "../../_ui/useAct";
import styles from "./book.module.css";

export function EditReading({ book, reading, label }: { book: { id: string; title: string }; reading?: Reading; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={forms.textButton} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open ? <ReadingSheet book={book} reading={reading} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Being on the to-be-read list is separate from having read it, so a finished book can go back on. */
export function TbrToggle({ id, on }: { id: string; on: boolean }) {
  const { busy, error, run } = useAct();
  return (
    <>
      <Button variant="quiet" disabled={busy} aria-pressed={on} onClick={() => run(() => setTbr(id, !on))}>
        {on ? "On your to-read list" : "Add to my to-read list"}
      </Button>
      <FormError>{error}</FormError>
    </>
  );
}

const FIELDS: Record<string, string> = { subtitle: "subtitle", description: "description", isbn: "ISBN", published: "publication date", page_count: "page count", terms: "genres", series: "series", cover: "cover" };

/** Fills in what's missing from the book's source. Anything the owner typed stays as it is. */
export function RefreshDetails({ id, title, author, hasSource }: { id: string; title: string; author?: string; hasSource: boolean }) {
  const { busy, error, run } = useAct();
  const [said, setSaid] = useState("");
  const [choices, setChoices] = useState<Match[] | null>(null);
  const refresh = (match?: Match) =>
    run(
      () => refreshDetails(id, match),
      ({ matched, changed }) => {
        if (matched) {
          setChoices(null);
          setSaid(changed.length ? `Filled in: ${changed.map((c) => FIELDS[c] ?? c).join(", ")}.` : "Nothing new. Your own edits were left alone.");
        } else {
          setSaid("");
          run(() => lookUpBooks(`${title} ${author ?? ""}`), setChoices);
        }
      },
    );
  return (
    <>
      <button type="button" className={forms.textButton} disabled={busy} onClick={() => refresh()}>
        {busy ? "Looking…" : hasSource ? "Refresh details" : "Look up missing details"}
      </button>
      <span role="status" className={styles.quiet}>
        {said}
      </span>
      {choices ? null : <FormError>{error}</FormError>}
      {choices ? (
        <Sheet title="Which one is it?" onClose={() => setChoices(null)}>
          <p className={forms.about}>I couldn’t tell for certain. Only blank details get filled in, and your own words stay yours.</p>
          {choices.length ? (
            <ul className={styles.choices}>
              {choices.map((m) => (
                <li key={`${m.provider}${m.key}`}>
                  <span className={styles.choiceCover}>
                    <Cover book={{ id: m.key, title: m.title, authors: m.authors, cover: m.cover }} />
                  </span>
                  <span>
                    <strong>{m.title}</strong>
                    <br />
                    <span className={styles.quiet}>{[m.authors.join(", "), m.published].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Button variant="quiet" disabled={busy} onClick={() => refresh(m)} aria-label={`Use ${m.title}`}>
                    This one
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing in the catalog looks like it. You can fill the details in by hand with Edit.</p>
          )}
          <FormError>{error}</FormError>
        </Sheet>
      ) : null}
    </>
  );
}
