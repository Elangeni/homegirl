import type { Metadata } from "next";
import { Suspense } from "react";
import { duplicateGroups } from "@/lib/bookshelf/model";
import { readShelf } from "@/lib/bookshelf/server";
import { BackLink } from "@/ui/BackLink";
import { PageContent } from "@/ui/PageContent";
import { DeleteBook } from "../../_ui/DeleteBook";
import { Empty, Loading, Section, ShelfHeader } from "../../_ui/Page";
import { Shelf } from "../../_ui/Shelf";

export const metadata: Metadata = { title: "Possible duplicates" };

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

async function Duplicates() {
  const groups = duplicateGroups(await readShelf());
  if (!groups.length) return <Empty title="No two books look alike." />;
  return groups.map((group) => (
    <Section key={group[0].id} title={group[0].title}>
      <Shelf
        label={`Copies of ${group[0].title}`}
        books={group.map((b) => ({
          ...b,
          note: [n(b.readings.length, "reading"), n(b.access.length, "access record")].join(", "),
          extra: <DeleteBook id={b.id} title={b.title} readings={b.readings.length} />,
        }))}
      />
    </Section>
  ));
}

export default function DuplicatesPage() {
  return (
    <PageContent>
      <BackLink href="/bookshelf/library">Library</BackLink>
      <ShelfHeader title="Possible duplicates" lede="These share a title and author, or an ISBN. Different editions are fine to keep; if one is a mistake, delete the one with less in it." />
      <Suspense fallback={<Loading books={4} />}>
        <Duplicates />
      </Suspense>
    </PageContent>
  );
}
