import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { Club } from "@/lib/bookshelf/data";
import { formatDate, relativeDay, type ShelfBook } from "@/lib/bookshelf/model";
import { readClubs, readShelf, todayHere } from "@/lib/bookshelf/server";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "../_ui/Cover";
import lists from "../_ui/lists.module.css";
import { Empty, Loading, Section, ShelfHeader } from "../_ui/Page";
import { ClubButton } from "../_ui/records";

export const metadata: Metadata = { title: "Book clubs" };

function ClubRow({ club, books, today }: { club: Club; books: Map<string, ShelfBook>; today: string }) {
  const book = books.get(club.selections.find((s) => s.state === "current")?.bookId ?? "");
  const next = club.meetings.find((m) => m.meetsOn >= today);
  return (
    <li className={lists.row} data-plain={book ? undefined : true}>
      {book ? <Cover book={book} /> : null}
      <div>
        <Link href={`/bookshelf/clubs/${club.id}`} className={lists.name}>
          {club.name}
        </Link>
        <p>{book ? `Reading ${book.title}` : "No current selection"}</p>
        <p className={lists.quiet}>{next ? `Meets ${formatDate(next.meetsOn)}, ${relativeDay(next.meetsOn, today)}` : (club.cadence ?? "")}</p>
      </div>
    </li>
  );
}

async function Clubs() {
  const [clubs, shelf, today] = await Promise.all([readClubs(), readShelf(), todayHere()]);
  if (!clubs.length) return <Empty title="No book clubs yet.">Keep what a club is reading, when it meets, and the questions you want to bring. It’s only for you; nothing is shared.</Empty>;
  const books = new Map(shelf.map((b) => [b.id, b]));
  const [active, archived] = [clubs.filter((c) => !c.archived), clubs.filter((c) => c.archived)];
  return (
    <>
      {active.length ? (
        <ul className={lists.list}>
          {active.map((c) => (
            <ClubRow key={c.id} club={c} books={books} today={today} />
          ))}
        </ul>
      ) : null}
      {archived.length ? (
        <Section title="Clubs you’ve left">
          <ul className={lists.list}>
            {archived.map((c) => (
              <ClubRow key={c.id} club={c} books={books} today={today} />
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}

export default function ClubsPage() {
  return (
    <PageContent>
      <ShelfHeader title="Book clubs" lede="What each one is reading, and what you want to say about it." action={<ClubButton look="primary">Add a club</ClubButton>} />
      <Suspense fallback={<Loading books={2} />}>
        <Clubs />
      </Suspense>
    </PageContent>
  );
}
