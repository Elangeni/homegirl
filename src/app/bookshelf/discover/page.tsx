import type { Metadata } from "next";
import { Suspense } from "react";
import { MOODS, savedPicks } from "@/lib/bookshelf/discovery";
import { hasFinished, openReading } from "@/lib/bookshelf/model";
import { readShelf, readTerms, shelfClient } from "@/lib/bookshelf/server";
import { PageContent } from "@/ui/PageContent";
import { Loading, ShelfHeader } from "../_ui/Page";
import { BlindTable } from "./BlindTable";

export const metadata: Metadata = { title: "Judge a book by its cover" };

async function Table() {
  const { supabase } = await shelfClient();
  const [books, terms, saved] = await Promise.all([readShelf(), readTerms(), savedPicks(supabase)]);
  const names = (kind: string) => terms.filter((t) => t.kind === kind).map((t) => t.name);
  const unfinished = books.filter((b) => !hasFinished(b) && !openReading(b));
  const mine = (of: (b: (typeof books)[number]) => string[]) => [...new Set(unfinished.flatMap(of))].sort();
  return (
    <BlindTable
      saved={saved}
      startWith={unfinished.some((b) => b.cover) ? "shelf" : "new"}
      choices={{
        shelf: { genre: mine((b) => b.genres), subgenre: mine((b) => b.subgenres), mood: mine((b) => b.moods) },
        new: { genre: names("genre"), subgenre: names("subgenre"), mood: MOODS.map((m) => m.name) },
      }}
    />
  );
}

export default function DiscoverPage() {
  return (
    <PageContent>
      <ShelfHeader title="Judge a book by its cover" lede="Pick one that catches your eye. The title, the story and why it’s here stay hidden until you turn it over." />
      <Suspense fallback={<Loading books={8} />}>
        <Table />
      </Suspense>
    </PageContent>
  );
}
