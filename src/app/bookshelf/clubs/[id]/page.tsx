import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { ClubNote, Meeting } from "@/lib/bookshelf/data";
import { formatDate, formatTime, relativeDay } from "@/lib/bookshelf/model";
import { readClubs, readShelf, todayHere } from "@/lib/bookshelf/server";
import { BackLink } from "@/ui/BackLink";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "../../_ui/Cover";
import lists from "../../_ui/lists.module.css";
import { Loading, Section, ShelfHeader } from "../../_ui/Page";
import { ClubButton, ClubNoteButton, MeetingButton, SelectionButton } from "../../_ui/records";
import { StatusMenu } from "../../_ui/StatusMenu";
import { LeaveClub, SelectionActions } from "./ClubTools";

export async function generateMetadata({ params }: PageProps<"/bookshelf/clubs/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: (await readClubs()).find((c) => c.id === id)?.name ?? "Book club" };
}

const KINDS: { kind: ClubNote["kind"]; title: string; add: string }[] = [
  { kind: "question", title: "Questions to ask", add: "Add a question" },
  { kind: "quote", title: "Quotes to bring", add: "Add a quote" },
  { kind: "thought", title: "Thoughts", add: "Add a thought" },
];

async function OneClub({ params }: Pick<PageProps<"/bookshelf/clubs/[id]">, "params">) {
  const { id } = await params;
  const [clubs, shelf, today] = await Promise.all([readClubs(), readShelf(), todayHere()]);
  const club = clubs.find((c) => c.id === id);
  if (!club) notFound();
  const books = new Map(shelf.map((b) => [b.id, b]));
  const selections = club.selections.flatMap((s) => (books.has(s.bookId) ? [{ ...s, book: books.get(s.bookId)! }] : []));
  const current = selections.find((s) => s.state === "current");
  const options = selections.map((s) => ({ value: s.id, label: s.book.title }));
  const titleOf = (selectionId: string | null) => selections.find((s) => s.id === selectionId)?.book.title;
  const shelfOptions = [...shelf].sort((a, b) => a.title.localeCompare(b.title)).map((b) => ({ value: b.id, label: `${b.title}${b.authors[0] ? `, ${b.authors[0]}` : ""}` }));
  const ahead = club.meetings.filter((m) => m.meetsOn >= today);
  const before = club.meetings.filter((m) => m.meetsOn < today).reverse();
  // What's being discussed now comes first; earlier books' notes fold away.
  const now = club.notes.filter((n) => !n.selectionId || n.selectionId === current?.id || selections.find((s) => s.id === n.selectionId)?.state === "upcoming");
  const earlier = club.notes.filter((n) => !now.includes(n));

  const meeting = (m: Meeting) => (
    <li key={m.id} className={lists.row} data-plain>
      <div>
        <p className={lists.name}>
          {formatDate(m.meetsOn)}
          {m.meetsAt ? `, ${formatTime(m.meetsAt)}` : ""}
        </p>
        <p className={lists.quiet}>
          {[m.meetsOn >= today ? relativeDay(m.meetsOn, today) : "", titleOf(m.selectionId), m.location].filter(Boolean).join(" · ")}
          {m.link ? (
            <>
              {" · "}
              <a href={m.link} target="_blank" rel="noopener noreferrer">
                Meeting link
              </a>
            </>
          ) : null}
        </p>
      </div>
      <div className={lists.actions}>
        <MeetingButton clubId={club.id} meeting={m} books={options} label={`Edit the meeting on ${formatDate(m.meetsOn)}`}>
          Edit
        </MeetingButton>
      </div>
    </li>
  );
  const note = (n: ClubNote) => (
    <li key={n.id} className={lists.row} data-plain>
      <div>
        <p className={lists.words}>{n.body}</p>
        {titleOf(n.selectionId) ? <p className={lists.quiet}>{titleOf(n.selectionId)}</p> : null}
      </div>
      <div className={lists.actions}>
        <ClubNoteButton clubId={club.id} note={n} books={options} label={`Edit note: ${n.body.slice(0, 40)}`}>
          Edit
        </ClubNoteButton>
      </div>
    </li>
  );
  const list = (state: "upcoming" | "past") =>
    selections
      .filter((s) => s.state === state)
      .map((s) => (
        <li key={s.id} className={lists.row}>
          <Cover book={s.book} />
          <div>
            <Link href={`/bookshelf/books/${s.bookId}`} className={lists.name}>
              {s.book.title}
            </Link>
            <p className={lists.quiet}>{s.book.authors.join(", ")}</p>
          </div>
          <div className={lists.actions}>
            <SelectionActions id={s.id} title={s.book.title} state={s.state} />
          </div>
        </li>
      ));
  const [upcoming, past] = [list("upcoming"), list("past")];

  return (
    <>
      <ShelfHeader title={club.name} lede={[club.cadence, club.archived ? "You’ve left this club." : ""].filter(Boolean).join(". ")} action={<ClubButton club={club} look="quiet">Edit club</ClubButton>} />
      {club.description ? <p className={lists.words}>{club.description}</p> : null}
      <Section title="Reading now">
        {current ? (
          <div className={lists.now}>
            <div className={lists.nowCover}>
              <Cover book={current.book} eager />
            </div>
            <div className={lists.nowText}>
              <Link href={`/bookshelf/books/${current.bookId}`} className={lists.name}>
                {current.book.title}
              </Link>
              <span>{current.book.authors.join(", ")}</span>
              <StatusMenu book={current.book} />
              <div className={lists.actions}>
                <SelectionActions id={current.id} title={current.book.title} state="current" />
              </div>
            </div>
          </div>
        ) : (
          <p className={lists.quiet}>Nothing chosen. Add a selection, then mark it as the one you’re reading now.</p>
        )}
      </Section>
      <Section title="Meetings">
        {ahead.length ? <ul className={lists.list}>{ahead.map(meeting)}</ul> : <p className={lists.quiet}>Nothing scheduled.</p>}
        <div>
          <MeetingButton clubId={club.id} books={options} current={current?.id}>
            Add a meeting
          </MeetingButton>
        </div>
        {before.length ? (
          <details className={lists.fold}>
            <summary>Past meetings ({before.length})</summary>
            <ul className={lists.list}>{before.map(meeting)}</ul>
          </details>
        ) : null}
      </Section>
      {KINDS.map(({ kind, title, add }) => {
        const here = now.filter((n) => n.kind === kind);
        return (
          <Section key={kind} title={title}>
            {here.length ? <ul className={lists.list}>{here.map(note)}</ul> : null}
            <div>
              <ClubNoteButton clubId={club.id} kind={kind} books={options} current={current?.id}>
                {add}
              </ClubNoteButton>
            </div>
          </Section>
        );
      })}
      {earlier.length ? (
        <details className={lists.fold}>
          <summary>Notes on earlier books ({earlier.length})</summary>
          <ul className={lists.list}>{earlier.map(note)}</ul>
        </details>
      ) : null}
      <Section title="Coming up">
        {upcoming.length ? <ul className={lists.list}>{upcoming}</ul> : <p className={lists.quiet}>No upcoming selections.</p>}
        <div className={lists.actions}>
          {shelf.length ? (
            <SelectionButton clubId={club.id} books={shelfOptions}>
              Add a selection
            </SelectionButton>
          ) : null}
          <span className={lists.quiet}>
            Not on your shelf yet? <Link href="/bookshelf/add?to=want">Add the book first</Link>.
          </span>
        </div>
      </Section>
      {past.length ? (
        <Section title="Already discussed">
          <ul className={lists.list}>{past}</ul>
        </Section>
      ) : null}
      <div className={lists.actions}>
        <LeaveClub id={club.id} name={club.name} archived={club.archived} />
      </div>
    </>
  );
}

export default function ClubPage({ params }: PageProps<"/bookshelf/clubs/[id]">) {
  return (
    <PageContent>
      <BackLink href="/bookshelf/clubs">Book clubs</BackLink>
      <Suspense fallback={<Loading books={2} />}>
        <OneClub params={params} />
      </Suspense>
    </PageContent>
  );
}
