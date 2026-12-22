import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { browse, browseHref, parseBrowse, SHELF_PREFS_KEY, type ShelfPrefs } from "@/lib/bookshelf/browse";
import { duplicateGroups } from "@/lib/bookshelf/model";
import { readHolds, readShelf } from "@/lib/bookshelf/server";
import { getPreference } from "@/lib/preferences";
import { ButtonLink } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Empty, Loading, ShelfHeader } from "../_ui/Page";
import { BookList } from "./BookList";
import { LibraryControls } from "./LibraryControls";
import styles from "./library.module.css";

export const metadata: Metadata = { title: "Library" };

async function Library({ searchParams }: Pick<PageProps<"/bookshelf/library">, "searchParams">) {
  const [params, prefs, books, holds] = await Promise.all([searchParams, getPreference<ShelfPrefs>(SHELF_PREFS_KEY), readShelf(), readHolds()]);
  if (!books.length)
    return (
      <Empty
        title="The shelves are bare, for now."
        action={
          <>
            <ButtonLink href="/bookshelf/add">Add a book</ButtonLink>
            <ButtonLink href="/bookshelf/data" variant="quiet">
              Bring in a spreadsheet
            </ButtonLink>
          </>
        }
      >
        Add a favorite, or bring your whole reading tracker over at once.
      </Empty>
    );

  const state = parseBrowse(params, prefs ?? {});
  const waiting = new Set(holds.filter((h) => h.status === "waiting" || h.status === "ready").map((h) => h.bookId));
  const found = browse(books, state, waiting);
  const twins = duplicateGroups(books).length;
  const page = (n: number) => browseHref("/bookshelf/library", state, { page: n });

  return (
    <>
      <LibraryControls state={state} facets={found.facets} matched={found.matched} total={found.total} />
      {twins ? (
        <p className={styles.twins}>
          <Link href="/bookshelf/library/duplicates">{twins === 1 ? "Two of your books look the same" : `${twins} sets of books look the same`}</Link>
        </p>
      ) : null}
      {found.matched ? (
        <BookList books={found.books} view={state.view} />
      ) : (
        <Empty title="No books match all of that." action={<ButtonLink href={browseHref("/bookshelf/library", state, { q: "", filters: {} })} variant="quiet">Show every book</ButtonLink>}>
          Try taking off a filter, or searching for fewer words.
        </Empty>
      )}
      {found.pages > 1 ? (
        <nav className={styles.pages} aria-label="Pages">
          {found.page > 1 ? <ButtonLink variant="quiet" href={page(found.page - 1)}>Previous</ButtonLink> : null}
          <span>
            Page {found.page} of {found.pages}
          </span>
          {found.page < found.pages ? <ButtonLink variant="quiet" href={page(found.page + 1)}>Next</ButtonLink> : null}
        </nav>
      ) : null}
    </>
  );
}

export default function LibraryPage({ searchParams }: PageProps<"/bookshelf/library">) {
  return (
    <PageContent>
      <ShelfHeader title="Library" action={<ButtonLink href="/bookshelf/add?to=shelf">Add a book</ButtonLink>} />
      <Suspense fallback={<Loading books={12} />}>
        <Library searchParams={searchParams} />
      </Suspense>
    </PageContent>
  );
}
