"use client";

import type { Club, Hold, Meeting, Price, Quote, SeriesEntry, Subscription, ClubNote } from "@/lib/bookshelf/data";
import { ACCESS_KINDS, FORMATS, HOLD_STATUSES, INSTALLMENT_KINDS, localToday, type Access } from "@/lib/bookshelf/model";
import { RecordButton, type RecordField } from "./RecordSheet";

// Each kind of small record: which questions its form asks. All of them are optional
// unless the server says otherwise.

type Option = { value: string; label: string };
type Look = "text" | "quiet" | "primary";
type Common = { look?: Look; children: React.ReactNode; label?: string };

const isLoan = (kind: unknown) => kind === "library" || kind === "borrowed";
const isSubscription = (kind: unknown) => kind === "kindle_unlimited" || kind === "subscription";

const pickBook = (books?: Option[]): RecordField[] => (books ? [{ name: "book_id", label: "Book", type: "select", options: books, blank: "Choose a book" }] : []);

/** A copy, loan or subscription title. Without bookId, the form asks which book. */
export function AccessButton({ bookId, books, access, kind, subscriptions, ...rest }: Common & { bookId?: string; books?: Option[]; access?: Access; kind?: string; subscriptions: Option[] }) {
  return (
    <RecordButton
      {...rest}
      kind="access"
      recordId={access?.id}
      title={access ? "Edit how you have it" : kind === "library" ? "Add a library loan" : "How do you have it?"}
      fixed={bookId ? { book_id: bookId } : {}}
      initial={
        access
          ? { kind: access.kind, format: access.format, provider: access.provider, subscription_id: access.subscriptionId, borrowed_on: access.borrowedOn, due_on: access.dueOn, returned_on: access.returnedOn, renewals: access.renewals, notes: access.notes }
          : { kind: kind ?? "physical", borrowed_on: isLoan(kind) ? localToday() : null, renewals: 0 }
      }
      fields={[
        ...(bookId ? [] : pickBook(books)),
        { name: "kind", label: "What it is", type: "select", options: ACCESS_KINDS },
        { name: "provider", label: "Library, service or person", when: (v) => v.kind !== "physical" && v.kind !== "kindle_unlimited" },
        { name: "format", label: "Format", type: "select", options: FORMATS, blank: "Not recorded" },
        ...(subscriptions.length ? [{ name: "subscription_id", label: "Subscription", type: "select" as const, options: subscriptions, blank: "Not linked", when: (v: { kind?: unknown }) => isSubscription(v.kind) }] : []),
        { name: "borrowed_on", label: "Borrowed on", type: "date", when: (v) => isLoan(v.kind) || isSubscription(v.kind) },
        { name: "due_on", label: "Due back", type: "date", when: (v) => isLoan(v.kind) || isSubscription(v.kind) },
        { name: "renewals", label: "Times renewed", type: "number", when: (v) => v.kind === "library" },
        { name: "returned_on", label: "Returned on", type: "date", when: (v) => isLoan(v.kind) || isSubscription(v.kind) },
        { name: "notes", label: "Notes", type: "area" },
      ]}
      remove={{ label: "Delete this record", question: "Delete this record? The book and its reading history stay." }}
    />
  );
}

export function HoldButton({ bookId, books, hold, ...rest }: Common & { bookId?: string; books?: Option[]; hold?: Hold }) {
  return (
    <RecordButton
      {...rest}
      kind="hold"
      recordId={hold?.id}
      title={hold ? "Edit this hold" : "Add a library hold"}
      fixed={bookId ? { book_id: bookId } : {}}
      initial={hold ? { library: hold.library, format: hold.format, placed_on: hold.placedOn, estimated_on: hold.estimatedOn, claim_by: hold.claimBy, status: hold.status, notes: hold.notes } : { status: "waiting", placed_on: localToday() }}
      fields={[
        ...(bookId ? [] : pickBook(books)),
        { name: "library", label: "Library or service" },
        { name: "format", label: "Format", type: "select", options: FORMATS, blank: "Not recorded" },
        { name: "status", label: "Where it stands", type: "select", options: HOLD_STATUSES },
        { name: "placed_on", label: "Placed on", type: "date" },
        { name: "estimated_on", label: "Expected around", type: "date", when: (v) => v.status === "waiting" },
        { name: "claim_by", label: "Pick up or claim by", type: "date", when: (v) => v.status !== "canceled" },
        { name: "notes", label: "Notes", type: "area" },
      ]}
      remove={{ label: "Delete this hold", question: "Delete this hold? The book stays." }}
    />
  );
}

export function QuoteButton({ bookId, quote, readings, ...rest }: Common & { bookId: string; quote?: Quote; readings: Option[] }) {
  return (
    <RecordButton
      {...rest}
      kind="quote"
      recordId={quote?.id}
      title={quote ? "Edit this quote" : "Keep a quote"}
      fixed={{ book_id: bookId, ...(readings.length === 1 ? { reading_id: readings[0].value } : {}) }}
      initial={quote ? { body: quote.body, location: quote.location, reading_id: quote.readingId } : { reading_id: readings[0]?.value }}
      fields={[
        { name: "body", label: "The quote", type: "area" },
        { name: "location", label: "Where it is", placeholder: "Page 42" },
        ...(readings.length > 1 ? [{ name: "reading_id", label: "From which reading", type: "select" as const, options: readings, blank: "Not tied to one" }] : []),
      ]}
      remove={{ label: "Delete this quote", question: "Delete this quote?" }}
    />
  );
}

export function PriceButton({ subscriptionId, price, ...rest }: Common & { subscriptionId: string; price?: Price }) {
  return (
    <RecordButton
      {...rest}
      kind="price"
      recordId={price?.id}
      title={price ? "Edit this price" : "Add a price"}
      fixed={{ subscription_id: subscriptionId }}
      initial={price ? { amount: price.amount, starts_on: price.startsOn, promotional: price.promotional, covers_months: price.coversMonths } : { starts_on: localToday() }}
      fields={[
        { name: "amount", label: "Price per charge", type: "number", placeholder: "11.99" },
        { name: "starts_on", label: "Starting", type: "date" },
        { name: "promotional", label: "This is a promotional price", type: "check" },
        { name: "covers_months", label: "One charge covers this many months", type: "number", hint: "if not the usual", when: (v) => Boolean(v.promotional) },
      ]}
      remove={{ label: "Delete this price", question: "Delete this price? Totals are worked out again without it." }}
    />
  );
}

export function SubscriptionButton({ subscription: s, ...rest }: Common & { subscription: Subscription }) {
  return (
    <RecordButton
      {...rest}
      kind="subscription"
      recordId={s.id}
      title="Edit subscription"
      initial={{ name: s.name, started_on: s.startedOn, billing_months: s.billingMonths, currency: s.currency, renews_on: s.renewsOn, canceled_on: s.canceledOn, notes: s.notes }}
      fields={[
        { name: "name", label: "Name" },
        { name: "started_on", label: "Started on", type: "date" },
        { name: "billing_months", label: "Months between charges", type: "number" },
        { name: "currency", label: "Currency" },
        { name: "renews_on", label: "Next renewal", type: "date", hint: "blank to work it out" },
        { name: "canceled_on", label: "Cancelled on", type: "date" },
        { name: "notes", label: "Notes", type: "area" },
      ]}
      remove={{ label: "Delete this subscription", question: "Delete this subscription and its price history? Books and readings stay, without the link." }}
    />
  );
}

export function ClubButton({ club, ...rest }: Common & { club?: Club }) {
  return (
    <RecordButton
      {...rest}
      kind="club"
      recordId={club?.id}
      title={club ? "Edit this club" : "Add a book club"}
      initial={club ? { name: club.name, description: club.description, cadence: club.cadence } : {}}
      fields={[
        { name: "name", label: "Name" },
        { name: "description", label: "About it", type: "area" },
        { name: "cadence", label: "How often you meet", placeholder: "First Tuesday of the month" },
      ]}
    />
  );
}

export function SelectionButton({ clubId, books, ...rest }: Common & { clubId: string; books: Option[] }) {
  return (
    <RecordButton
      {...rest}
      kind="selection"
      title="Add a selection"
      fixed={{ club_id: clubId }}
      initial={{ state: "upcoming" }}
      fields={[...pickBook(books), { name: "state", label: "When", type: "select", options: [{ value: "upcoming", label: "Coming up" }, { value: "past", label: "Already discussed" }] }]}
    />
  );
}

export function MeetingButton({ clubId, meeting, books, current, ...rest }: Common & { clubId: string; meeting?: Meeting; books: Option[]; current?: string }) {
  return (
    <RecordButton
      {...rest}
      kind="meeting"
      recordId={meeting?.id}
      title={meeting ? "Edit this meeting" : "Add a meeting"}
      fixed={{ club_id: clubId }}
      initial={meeting ? { meets_on: meeting.meetsOn, meets_at: meeting.meetsAt, selection_id: meeting.selectionId, link: meeting.link, location: meeting.location } : { selection_id: current }}
      fields={[
        { name: "meets_on", label: "Date", type: "date" },
        { name: "meets_at", label: "Time", type: "time" },
        { name: "selection_id", label: "Book", type: "select", options: books, blank: "No particular book" },
        { name: "location", label: "Where" },
        { name: "link", label: "Link", type: "url", placeholder: "https://" },
      ]}
      remove={{ label: "Delete this meeting", question: "Delete this meeting?" }}
    />
  );
}

export function ClubNoteButton({ clubId, note, books, current, kind = "thought", ...rest }: Common & { clubId: string; note?: ClubNote; books: Option[]; current?: string; kind?: ClubNote["kind"] }) {
  return (
    <RecordButton
      {...rest}
      kind="clubNote"
      recordId={note?.id}
      title={note ? "Edit this note" : "Add a note for the discussion"}
      fixed={{ club_id: clubId }}
      initial={note ? { kind: note.kind, body: note.body, selection_id: note.selectionId } : { kind, selection_id: current }}
      fields={[
        { name: "kind", label: "What it is", type: "select", options: [{ value: "question", label: "A question to ask" }, { value: "quote", label: "A quote" }, { value: "thought", label: "A thought" }] },
        { name: "body", label: "Your words", type: "area" },
        { name: "selection_id", label: "About", type: "select", options: books, blank: "The club in general" },
      ]}
      remove={{ label: "Delete this note", question: "Delete this note?" }}
    />
  );
}

export function EntryButton({ seriesId, entry, books, ...rest }: Common & { seriesId: string; entry?: SeriesEntry; books: Option[] }) {
  return (
    <RecordButton
      {...rest}
      kind="entry"
      recordId={entry?.id}
      title={entry ? "Edit this installment" : "Add an installment"}
      fixed={{ series_id: seriesId }}
      initial={entry ? { book_id: entry.bookId, title: entry.title, number: entry.number, kind: entry.kind, release_date: entry.releaseDate } : { kind: "main" }}
      fields={[
        { name: "book_id", label: "Book on your shelf", type: "select", options: books, blank: "Not on my shelf yet" },
        { name: "title", label: "Title", when: (v) => !v.book_id },
        { name: "number", label: "Number", type: "number", placeholder: "1, 2, 2.5…" },
        { name: "kind", label: "What it is", type: "select", options: INSTALLMENT_KINDS },
        { name: "release_date", label: "Release date", type: "partial" },
      ]}
      remove={{ label: "Remove from the series", question: "Remove this installment from the series? If it’s a book on your shelf, the book stays." }}
    />
  );
}
