import type { Metadata } from "next";
import { Suspense } from "react";
import { facets, matchesFilters, parseBrowse, sortBooks, type FacetKey } from "@/lib/bookshelf/browse";
import { canReadNow } from "@/lib/bookshelf/model";
import { readHolds, readShelf } from "@/lib/bookshelf/server";
import { ButtonLink } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Empty, Loading, ShelfHeader } from "../_ui/Page";
import { TbrShelf } from "./TbrShelf";

export const metadata: Metadata = { title: "To read" };

const KEYS: FacetKey[] = ["genre", "subgenre", "mood", "format", "source", "available"];

async function Tbr({ searchParams }: Pick<PageProps<"/bookshelf/tbr">, "searchParams">) {
  const [params, all, holds] = await Promise.all([searchParams, readShelf(), readHolds()]);
  const waiting = new Set(holds.filter((h) => h.status === "waiting" || h.status === "ready").map((h) => h.bookId));
  const books = sortBooks(all.filter((b) => b.tbr !== null), "tbr");
  if (!books.length)
    return (
      <Empty
        title="Nothing waiting, and that’s fine."
        action={
          <>
            <ButtonLink href="/bookshelf/add?to=want">Add a book</ButtonLink>
            <ButtonLink href="/bookshelf/discover" variant="quiet">
              Find one by its cover
            </ButtonLink>
          </>
        }
      >
        When something catches your eye, put it here. It’s a shelf to choose from, not a list to get through.
      </Empty>
    );
  const state = parseBrowse(params);
  const filters = Object.fromEntries(Object.entries(state.filters).filter(([k]) => KEYS.includes(k as FacetKey)));
  const shown = books.filter((b) => matchesFilters(b, filters, waiting));
  return (
    <TbrShelf
      state={{ ...state, filters, view: "gallery", sort: "added", q: "" }}
      facets={facets(books, filters, waiting, KEYS)}
      books={shown.map((b) => ({ ...b, available: canReadNow(b), held: waiting.has(b.id) }))}
      order={books.map((b) => b.id)}
    />
  );
}

export default function TbrPage({ searchParams }: PageProps<"/bookshelf/tbr">) {
  return (
    <PageContent>
      <ShelfHeader title="To read" lede="Books that caught your eye. Read them whenever, or never." action={<ButtonLink href="/bookshelf/add?to=want">Add a book</ButtonLink>} />
      <Suspense fallback={<Loading />}>
        <Tbr searchParams={searchParams} />
      </Suspense>
    </PageContent>
  );
}
