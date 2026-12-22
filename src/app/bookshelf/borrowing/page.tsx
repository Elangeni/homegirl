import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { FORMATS, HOLD_STATUSES, formatDate, labelOf, relativeDay, type ShelfBook } from "@/lib/bookshelf/model";
import { readHolds, readShelf, readSubscriptions, todayHere } from "@/lib/bookshelf/server";
import { PageContent } from "@/ui/PageContent";
import { Cover } from "../_ui/Cover";
import lists from "../_ui/lists.module.css";
import { ClaimHold, LoanActions } from "../_ui/Loans";
import { Empty, Loading, Section, ShelfHeader } from "../_ui/Page";
import { AccessButton, HoldButton } from "../_ui/records";

export const metadata: Metadata = { title: "Borrowing" };

const bookOptions = (books: ShelfBook[]) =>
  [...books].sort((a, b) => a.title.localeCompare(b.title)).map((b) => ({ value: b.id, label: `${b.title}${b.authors[0] ? `, ${b.authors[0]}` : ""}` }));

function Row({ book, line, children }: { book: ShelfBook; line: string; children?: ReactNode }) {
  return (
    <li className={lists.row}>
      <Cover book={book} />
      <div>
        <Link href={`/bookshelf/books/${book.id}`} className={lists.name}>
          {book.title}
        </Link>
        <p className={lists.quiet}>{line}</p>
      </div>
      <div className={lists.actions}>{children}</div>
    </li>
  );
}

async function AddButtons() {
  const [books, subs] = await Promise.all([readShelf(), readSubscriptions()]);
  if (!books.length) return null;
  const options = bookOptions(books);
  return (
    <div className={lists.actions}>
      <AccessButton look="primary" kind="library" books={options} subscriptions={subs.map((s) => ({ value: s.id, label: s.name }))}>
        Add a loan
      </AccessButton>
      <HoldButton look="quiet" books={options}>
        Add a hold
      </HoldButton>
    </div>
  );
}

async function Borrowing() {
  const [books, holds, subs, today] = await Promise.all([readShelf(), readHolds(), readSubscriptions(), todayHere()]);
  const byId = new Map(books.map((b) => [b.id, b]));
  const subscriptions = subs.map((s) => ({ value: s.id, label: s.name }));
  const loans = books.flatMap((book) => book.access.filter((a) => a.kind === "library" || a.kind === "borrowed" || (a.dueOn && !a.returnedOn)).map((loan) => ({ book, loan })));
  const out = loans.filter((l) => !l.loan.returnedOn).sort((a, b) => (a.loan.dueOn ?? "9999").localeCompare(b.loan.dueOn ?? "9999"));
  const back = loans.filter((l) => l.loan.returnedOn).sort((a, b) => b.loan.returnedOn!.localeCompare(a.loan.returnedOn!));
  const known = holds.filter((h) => byId.has(h.bookId));
  const waiting = known
    .filter((h) => h.status === "ready" || h.status === "waiting")
    .sort((a, b) => Number(b.status === "ready") - Number(a.status === "ready") || (a.claimBy ?? a.estimatedOn ?? "9999").localeCompare(b.claimBy ?? b.estimatedOn ?? "9999"));
  const past = known.filter((h) => h.status !== "ready" && h.status !== "waiting");
  if (!loans.length && !known.length)
    return (
      <Empty title="Nothing borrowed.">
        {books.length ? "Note a library loan or a hold here and its date will show on your overview. Homegirl never signs in to your library." : "Add a book to your shelf first, then note where you borrowed it."}
      </Empty>
    );

  return (
    <>
      <Section title="On loan">
        {out.length ? (
          <ul className={lists.list}>
            {out.map(({ book, loan }) => (
              <Row
                key={loan.id}
                book={book}
                line={[
                  loan.provider ?? (loan.kind === "borrowed" ? "Borrowed" : "Library"),
                  labelOf(FORMATS, loan.format),
                  loan.dueOn ? `Due ${formatDate(loan.dueOn)}, ${relativeDay(loan.dueOn, today)}` : "No due date",
                  loan.renewals ? `Renewed ${loan.renewals === 1 ? "once" : `${loan.renewals} times`}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              >
                <LoanActions loan={loan} title={book.title} />
                <AccessButton bookId={book.id} access={loan} subscriptions={subscriptions} label={`Edit loan of ${book.title}`}>
                  Edit
                </AccessButton>
              </Row>
            ))}
          </ul>
        ) : (
          <p className={lists.quiet}>Nothing out at the moment.</p>
        )}
      </Section>
      <Section title="Holds">
        {waiting.length ? (
          <ul className={lists.list}>
            {waiting.map((h) => {
              const book = byId.get(h.bookId)!;
              return (
                <Row
                  key={h.id}
                  book={book}
                  line={[
                    h.library,
                    labelOf(FORMATS, h.format),
                    labelOf(HOLD_STATUSES, h.status),
                    h.claimBy ? `Claim by ${formatDate(h.claimBy)}, ${relativeDay(h.claimBy, today)}` : h.estimatedOn ? `Expected around ${formatDate(h.estimatedOn)}` : "",
                    h.placedOn ? `Placed ${formatDate(h.placedOn, { short: true })}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  <ClaimHold hold={h} title={book.title} />
                  <HoldButton bookId={book.id} hold={h} label={`Edit hold on ${book.title}`}>
                    Edit
                  </HoldButton>
                </Row>
              );
            })}
          </ul>
        ) : (
          <p className={lists.quiet}>No holds waiting.</p>
        )}
      </Section>
      {back.length || past.length ? (
        <details className={lists.fold}>
          <summary>Returned loans and past holds ({back.length + past.length})</summary>
          <ul className={lists.list}>
            {back.map(({ book, loan }) => (
              <Row key={loan.id} book={book} line={[loan.provider, `Returned ${formatDate(loan.returnedOn)}`].filter(Boolean).join(" · ")}>
                <AccessButton bookId={book.id} access={loan} subscriptions={subscriptions} label={`Edit loan of ${book.title}`}>
                  Edit
                </AccessButton>
              </Row>
            ))}
            {past.map((h) => (
              <Row key={h.id} book={byId.get(h.bookId)!} line={["Hold", h.library, labelOf(HOLD_STATUSES, h.status)].filter(Boolean).join(" · ")}>
                <HoldButton bookId={h.bookId} hold={h} label={`Edit hold on ${byId.get(h.bookId)!.title}`}>
                  Edit
                </HoldButton>
              </Row>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

export default function BorrowingPage() {
  return (
    <PageContent>
      <ShelfHeader
        title="Borrowing"
        lede="Library loans, holds and books lent by friends."
        action={
          <Suspense fallback={null}>
            <AddButtons />
          </Suspense>
        }
      />
      <Suspense fallback={<Loading books={3} />}>
        <Borrowing />
      </Suspense>
    </PageContent>
  );
}
