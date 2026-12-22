import type { Metadata } from "next";
import { Suspense } from "react";
import { readShelf, readVocabulary } from "@/lib/bookshelf/server";
import { PageContent } from "@/ui/PageContent";
import { Fresh } from "../_ui/Fresh";
import { Loading, ShelfHeader } from "../_ui/Page";
import { AddBook } from "./AddBook";

export const metadata: Metadata = { title: "Add a book" };

async function Adding({ searchParams }: Pick<PageProps<"/bookshelf/add">, "searchParams">) {
  const [params, vocabulary, shelf] = await Promise.all([searchParams, readVocabulary(), readShelf()]);
  const place = typeof params.to === "string" ? params.to : undefined;
  const entries = shelf.map(({ id, title, authors, matchKey, isbn, provider, providerKey }) => ({ id, title, authors, matchKey, isbn, provider, providerKey }));
  return <AddBook vocabulary={vocabulary} shelf={entries} place={place} />;
}

export default function AddPage({ searchParams }: PageProps<"/bookshelf/add">) {
  return (
    <PageContent>
      <ShelfHeader title="Add a book" lede="A title and an author are plenty. Everything else can wait." />
      <Suspense fallback={<Loading />}>
        <Fresh>
          <Adding searchParams={searchParams} />
        </Fresh>
      </Suspense>
    </PageContent>
  );
}
