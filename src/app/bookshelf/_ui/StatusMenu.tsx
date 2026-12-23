"use client";

import { useState } from "react";
import { STATES, labelOf, localToday, openReading, stateOf, type BookState, type Reading, type ReadingStatus } from "@/lib/bookshelf/model";
import { Popover } from "@/ui/Popover";
import { changeState, setTbr } from "../actions";
import { FormError } from "./fields";
import styles from "./forms.module.css";
import { ReadingSheet } from "./ReadingSheet";
import { useAct } from "@/ui/useAct";

export type StatusBook = { id: string; title: string; tbr: number | null; readings: Reading[] };

/** A book's status, and what can sensibly happen next. Finishing or putting down opens an optional form. */
export function StatusMenu({ book }: { book: StatusBook }) {
  const { busy, error, run } = useAct();
  const [sheet, setSheet] = useState<{ to: ReadingStatus; reading?: Reading } | null>(null);
  const state = stateOf(book);
  const open = openReading(book) ?? undefined;
  const read = book.readings.some((r) => r.status === "finished" || r.status === "dnf");

  const items: { label: string; to?: BookState; act?: () => void }[] = open
    ? [
        open.status === "reading" ? { label: "Pause it", to: "paused" } : { label: "Pick it back up", to: "reading" },
        { label: "I finished it", act: () => setSheet({ to: "finished", reading: open }) },
        { label: "I’m putting it down", act: () => setSheet({ to: "dnf", reading: open }) },
      ]
    : [
        { label: read ? "Read it again" : "Start reading", to: "reading" },
        ...(book.tbr === null ? [{ label: "Want to read", to: "want" as const }] : [{ label: "Take it off the list", act: () => run(() => setTbr(book.id, false)) }]),
        { label: read ? "Record another time I read it" : "I’ve already read it", act: () => setSheet({ to: "finished" }) },
        ...(read ? [] : [{ label: "I didn’t finish it", act: () => setSheet({ to: "dnf" }) }]),
      ];

  return (
    <>
      <Popover
        align="start"
        buttonClassName={styles.statusButton}
        buttonLabel={`${book.title}: ${labelOf(STATES, state) || "on the shelf"}. Change status`}
        button={
          <>
            {busy ? "Saving…" : labelOf(STATES, state) || "On the shelf"} <span aria-hidden="true">▾</span>
          </>
        }
      >
        {(close) => (
          <div className={styles.menu}>
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                className={styles.menuItem}
                disabled={busy}
                onClick={() => {
                  close();
                  if (item.act) item.act();
                  else run(() => changeState(book.id, item.to!, localToday(), crypto.randomUUID()));
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </Popover>
      <FormError>{error}</FormError>
      {sheet ? <ReadingSheet book={book} reading={sheet.reading} to={sheet.to} onClose={() => setSheet(null)} /> : null}
    </>
  );
}
