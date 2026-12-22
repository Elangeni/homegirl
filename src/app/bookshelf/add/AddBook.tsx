"use client";

import Link from "next/link";
import { useState } from "react";
import { findDuplicates } from "@/lib/bookshelf/model";
import type { Match } from "@/lib/bookshelf/providers";
import type { Vocabulary } from "@/lib/bookshelf/server";
import type { BookDraft } from "@/lib/bookshelf/write";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { lookUpBooks, lookUpDetails } from "../actions";
import { BookForm, type ShelfEntry } from "../_ui/BookForm";
import { Cover } from "../_ui/Cover";
import { FormError } from "../_ui/fields";
import forms from "../_ui/forms.module.css";
import { useAct } from "../_ui/useAct";
import styles from "./add.module.css";

const PLACES = ["want", "reading", "finished", "dnf", "shelf"];

/** Look a book up and check its details, or type it in. */
export function AddBook({ vocabulary, shelf, place }: { vocabulary: Vocabulary; shelf: ShelfEntry[]; place?: string }) {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [form, setForm] = useState<{ start?: BookDraft; coverFrom: string | null } | null>(null);
  const { busy, error, run } = useAct();
  const to = place && PLACES.includes(place) ? place : undefined;

  if (form)
    return <BookForm vocabulary={vocabulary} shelf={shelf} start={form.start} coverFrom={form.coverFrom} place={to} onBack={() => setForm(null)} />;

  const choose = (m: Match) => {
    setChosen(m.key);
    run(
      () => lookUpDetails(m),
      (d) =>
        setForm({
          coverFrom: d.cover,
          start: {
            title: d.title,
            subtitle: d.subtitle,
            authors: d.authors,
            description: d.description,
            isbn: d.isbn,
            published: d.published,
            pageCount: d.pageCount,
            genres: d.genres,
            primaryGenre: d.genres[0] ?? null,
            subgenres: d.subgenres,
            tropes: d.tropes,
            moods: [],
            links: [d.link],
            series: d.series ? [{ ...d.series, kind: "main" }] : [],
            provider: d.provider,
            providerKey: d.key,
          },
        }),
    );
  };

  return (
    <div className={styles.finder}>
      <form
        className={styles.search}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setChosen(null);
          run(
            () => lookUpBooks(query),
            (found) => {
              setMatches(found);
              setAsked(query);
            },
          );
        }}
      >
        <TextField label="Search by title, author or ISBN" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        <Button type="submit" disabled={busy || query.trim().length < 2}>
          {busy && !chosen ? "Looking…" : "Look it up"}
        </Button>
      </form>
      <button type="button" className={forms.textButton} onClick={() => setForm({ coverFrom: null })}>
        Or type it in yourself
      </button>
      <FormError>{error}</FormError>
      <div aria-live="polite">
        {matches && !matches.length ? (
          <p>Nothing found for “{asked}”. Try fewer words, or type it in yourself.</p>
        ) : null}
        {matches?.length ? (
          <ul className={styles.results} aria-label="Matching books">
            {matches.map((m) => {
              const mine = findDuplicates({ title: m.title, author: m.authors[0], provider: m.provider, providerKey: m.key }, shelf)[0];
              return (
                <li key={`${m.provider}${m.key}`} className={styles.result}>
                  <div className={styles.thumb}>
                    <Cover book={{ id: m.key, title: m.title, authors: m.authors, cover: m.cover }} />
                  </div>
                  <div className={styles.about}>
                    <h2 className={styles.title}>{m.title}</h2>
                    <p>{m.authors.join(", ") || "Author not listed"}</p>
                    <p className={styles.quiet}>{[m.published && `First published ${m.published}`, m.pageCount && `${m.pageCount} pages`].filter(Boolean).join(" · ")}</p>
                    {mine ? (
                      <p className={styles.quiet}>
                        On your shelf already. <Link href={`/bookshelf/books/${mine.id}`}>Open it</Link>
                      </p>
                    ) : null}
                  </div>
                  <Button variant="quiet" disabled={busy} onClick={() => choose(m)} aria-label={`Choose ${m.title}${m.authors[0] ? ` by ${m.authors[0]}` : ""}`}>
                    {busy && chosen === m.key ? "Getting details…" : "This one"}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      {matches ? <p className={styles.quiet}>Details come from Open Library. You can change any of them before saving.</p> : null}
    </div>
  );
}
