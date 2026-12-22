import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ASPECTS, labelOf, type ShelfBook, type TermKind } from "@/lib/bookshelf/model";
import { readShelf, readTerms } from "@/lib/bookshelf/server";
import { PageContent } from "@/ui/PageContent";
import lists from "../_ui/lists.module.css";
import { Loading, Section, ShelfHeader } from "../_ui/Page";
import { AddTag, EditTag } from "./TagTools";
import styles from "./tags.module.css";

export const metadata: Metadata = { title: "Genres & tags" };

const KINDS: { kind: TermKind; title: string; about: string; facet?: string; of: (b: ShelfBook) => string[] }[] = [
  { kind: "genre", title: "Genres", about: "What a book is.", facet: "genre", of: (b) => b.genres },
  { kind: "subgenre", title: "Subgenres", about: "A closer look.", facet: "subgenre", of: (b) => b.subgenres },
  { kind: "trope", title: "Tropes and themes", about: "What happens in it.", facet: "trope", of: (b) => b.tropes },
  { kind: "mood", title: "Moods", about: "When you’d want to read it.", facet: "mood", of: (b) => b.moods },
  { kind: "positive", title: "What worked", about: "Offered when you record a reading. The part of a book each belongs to shapes your fingerprint.", of: (b) => b.readings.flatMap((r) => r.positive) },
  { kind: "negative", title: "What didn’t", about: "Offered when you record a reading.", of: (b) => b.readings.flatMap((r) => r.negative) },
  { kind: "dnf_reason", title: "Reasons for stopping", about: "Offered when you put a book down.", of: (b) => b.readings.flatMap((r) => r.dnfReasons) },
];

async function Tags() {
  const [terms, books] = await Promise.all([readTerms(), readShelf()]);
  return KINDS.map(({ kind, title, about, facet, of }) => {
    const counts = new Map<string, number>();
    for (const b of books) for (const n of new Set(of(b))) counts.set(n, (counts.get(n) ?? 0) + 1);
    const here = terms.filter((t) => t.kind === kind);
    return (
      <Section key={kind} title={title}>
        <p className={lists.quiet}>{about}</p>
        {here.length ? (
          <ul className={styles.tags}>
            {here.map((t) => {
              const n = counts.get(t.name) ?? 0;
              return (
                <li key={t.id}>
                  <span>
                    {facet && n ? <Link href={`/bookshelf/library?${new URLSearchParams({ [facet]: t.name })}`}>{t.name}</Link> : t.name}
                    <small>{[n ? `${n} book${n === 1 ? "" : "s"}` : "Not used yet", t.aspect ? labelOf(ASPECTS, t.aspect) : ""].filter(Boolean).join(" · ")}</small>
                  </span>
                  <EditTag term={t} used={n} />
                </li>
              );
            })}
          </ul>
        ) : null}
        <AddTag kind={kind} title={title} />
      </Section>
    );
  });
}

export default function TagsPage() {
  return (
    <PageContent>
      <ShelfHeader title="Genres & tags" lede="Rename one and it changes everywhere. Give it a name already in use and the two become one." />
      <Suspense fallback={<Loading books={2} />}>
        <Tags />
      </Suspense>
    </PageContent>
  );
}
