import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { readBook, readShelf, readVocabulary } from "@/lib/bookshelf/server";
import { PageContent } from "@/ui/PageContent";
import { BookForm } from "../../../_ui/BookForm";
import { Fresh } from "../../../_ui/Fresh";
import { Loading, ShelfHeader } from "../../../_ui/Page";

export const metadata: Metadata = { title: "Edit book" };

async function Editing({ params }: Pick<PageProps<"/bookshelf/books/[id]/edit">, "params">) {
  const { id } = await params;
  const [book, vocabulary, shelf] = await Promise.all([readBook(id), readVocabulary(), readShelf()]);
  if (!book) notFound();
  const { title, subtitle, authors, description, isbn, published, pageCount, genres, primaryGenre, subgenres, tropes, moods, links, series } = book;
  return (
    <BookForm
      vocabulary={vocabulary}
      shelf={shelf.map((b) => ({ id: b.id, title: b.title, authors: b.authors, matchKey: b.matchKey, isbn: b.isbn, provider: b.provider, providerKey: b.providerKey }))}
      start={{ title, subtitle, authors, description, isbn, published, pageCount, genres, primaryGenre, subgenres, tropes, moods, links, series: series.map((s) => ({ name: s.name, number: s.number, kind: s.kind })) }}
      editing={{ id: book.id, cover: book.cover }}
    />
  );
}

export default function EditBookPage({ params }: PageProps<"/bookshelf/books/[id]/edit">) {
  return (
    <PageContent>
      <ShelfHeader title="Edit book" lede="What you change here is yours: looking up details later never replaces it." />
      <Suspense fallback={<Loading books={1} />}>
        <Fresh>
          <Editing params={params} />
        </Fresh>
      </Suspense>
    </PageContent>
  );
}
