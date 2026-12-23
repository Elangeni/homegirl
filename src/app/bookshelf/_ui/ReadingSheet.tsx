"use client";

import { useEffect, useState } from "react";
import { ACCESS_KINDS, DNF_FEELINGS, FORMATS, REVISITS, localToday, type Reading, type ReadingStatus } from "@/lib/bookshelf/model";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { deleteReading, readingChoices, saveReading, type ReadingChoices } from "../actions";
import { Confirm } from "@/ui/Confirm";
import { FormError, PartialDate, Radios, Select, Tags, TextArea, num } from "./fields";
import styles from "./forms.module.css";
import { Sheet } from "@/ui/Sheet";
import { StarInput } from "@/ui/StarInput";
import { useAct } from "@/ui/useAct";

const STATUS: { value: ReadingStatus; label: string }[] = [
  { value: "reading", label: "Reading" },
  { value: "paused", label: "Paused" },
  { value: "finished", label: "Finished" },
  { value: "dnf", label: "Put down" },
];

export type ReadingSheetProps = {
  book: { id: string; title: string };
  /** The reading to change; leave out to record a new one. */
  reading?: Reading;
  /** The status the form opens on, such as finishing a book that's being read. */
  to?: ReadingStatus;
  onClose: () => void;
  onSaved?: () => void;
};

const NONE: ReadingChoices = { positive: [], negative: [], reasons: [], subscriptions: [] };

/** One time through a book. Only the status matters; everything else is there if it's wanted. */
export function ReadingSheet({ book, reading, to, onClose, onSaved }: ReadingSheetProps) {
  const [id] = useState(() => reading?.id ?? crypto.randomUUID());
  const [choices, setChoices] = useState(NONE);
  const [status, setStatus] = useState<ReadingStatus>(to ?? reading?.status ?? "finished");
  // Closing a book now most likely means today; recording an old one shouldn't assume it.
  const closing = Boolean(to && reading && (to === "finished" || to === "dnf") && !reading.endedOn);
  const [v, setV] = useState(() => ({
    startedOn: reading?.startedOn ?? (to === "reading" ? localToday() : null),
    endedOn: reading?.endedOn ?? (closing ? localToday() : null),
    rating: reading?.rating ?? null,
    review: reading?.review ?? "",
    notes: reading?.notes ?? "",
    format: reading?.format ?? "",
    source: reading?.source ?? "",
    subscriptionId: reading?.subscriptionId ?? "",
    progress: reading?.progress === null || reading?.progress === undefined ? "" : String(reading.progress),
    progressUnit: reading?.progressUnit ?? "page",
    positive: reading?.positive ?? [],
    negative: reading?.negative ?? [],
    dnfReasons: reading?.dnfReasons ?? [],
    dnfWhere: reading?.dnfWhere ?? "",
    dnfFeeling: reading?.dnfFeeling ?? "",
    dnfRevisit: reading?.dnfRevisit ?? "",
  }));
  const set = <K extends keyof typeof v>(key: K) => (value: (typeof v)[K]) => setV((now) => ({ ...now, [key]: value }));
  const { busy, error, run } = useAct();

  useEffect(() => {
    let here = true;
    readingChoices()
      .then((r) => here && r.ok && setChoices(r.value))
      .catch(() => {}); // The form works without suggestions.
    return () => {
      here = false;
    };
  }, []);

  const ended = status === "finished" || status === "dnf";
  // A shelf summary doesn't carry the words, so say nothing about them rather than blank them.
  const words = !reading || reading.review !== undefined;
  const save = () =>
    run(
      () =>
        saveReading(book.id, id, {
          status,
          startedOn: v.startedOn,
          ...(ended ? { endedOn: v.endedOn } : {}),
          rating: v.rating,
          ...(words || v.review ? { review: v.review } : {}),
          ...(words || v.notes ? { notes: v.notes } : {}),
          format: v.format as "" | "physical",
          source: v.source as "" | "physical",
          subscriptionId: v.source === "kindle_unlimited" || v.source === "subscription" ? v.subscriptionId : null,
          progress: num(v.progress),
          progressUnit: v.progressUnit as "page",
          positive: v.positive,
          negative: v.negative,
          ...(status === "dnf" ? { dnfReasons: v.dnfReasons, dnfWhere: v.dnfWhere, dnfFeeling: v.dnfFeeling as "", dnfRevisit: v.dnfRevisit as "" } : {}),
        }),
      () => {
        onSaved?.();
        onClose();
      },
    );

  const title = reading && !to ? "Edit this reading" : to === "finished" ? "Finished" : to === "dnf" ? "Putting it down" : "Record a reading";
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className={styles.about}>{book.title}</p>
        {to ? null : <Radios label="Status" value={status} options={STATUS} onChange={(s) => setStatus(s as ReadingStatus)} />}

        {status === "dnf" ? (
          <>
            <Radios label="How did it feel?" value={v.dnfFeeling} options={DNF_FEELINGS} onChange={(x) => set("dnfFeeling")(x as "disliked")} />
            <Tags label="Why did you stop?" hint="any that fit" value={v.dnfReasons} onChange={set("dnfReasons")} suggestions={choices.reasons} offer />
            <TextField label="Where you stopped" placeholder="Page 120, chapter 9, about halfway…" value={v.dnfWhere} onChange={(e) => set("dnfWhere")(e.target.value)} />
            <Radios label="Would you come back to it?" value={v.dnfRevisit} options={REVISITS} onChange={(x) => set("dnfRevisit")(x as "yes")} />
          </>
        ) : null}

        {ended ? <PartialDate label={status === "dnf" ? "Stopped on" : "Finished on"} value={v.endedOn} onChange={set("endedOn")} today /> : null}
        <StarInput value={v.rating} onChange={set("rating")} />
        <TextArea label="Thoughts" value={v.review} onChange={(e) => set("review")(e.target.value)} placeholder={words ? undefined : "What’s already written is kept unless you type here"} />

        <details className={styles.more} open={Boolean(reading && !to) || undefined}>
          <summary>More about this reading</summary>
          <div className={styles.form}>
            <PartialDate label="Started on" value={v.startedOn} onChange={set("startedOn")} today={!ended} />
            {ended ? null : (
              <div className={styles.pair}>
                <TextField label="Where you are (optional)" inputMode="numeric" value={v.progress} onChange={(e) => set("progress")(e.target.value)} />
                <Select label="Counted in" value={v.progressUnit} onChange={(x) => set("progressUnit")(x as "page")} options={[{ value: "page", label: "Pages" }, { value: "percent", label: "Percent" }]} />
              </div>
            )}
            <div className={styles.pair}>
              <Select label="Format" blank="Not recorded" options={FORMATS} value={v.format} onChange={(x) => set("format")(x as "physical")} />
              <Select label="Where it came from" blank="Not recorded" options={ACCESS_KINDS} value={v.source} onChange={(x) => set("source")(x as "physical")} />
            </div>
            {(v.source === "kindle_unlimited" || v.source === "subscription") && choices.subscriptions.length ? (
              <Select label="Which subscription" blank="Not recorded" options={choices.subscriptions} value={v.subscriptionId} onChange={set("subscriptionId")} />
            ) : null}
            <Tags label="What worked" value={v.positive} onChange={set("positive")} suggestions={choices.positive} offer />
            <Tags label="What didn’t" value={v.negative} onChange={set("negative")} suggestions={choices.negative} offer />
            <TextArea label="Private notes" value={v.notes} onChange={(e) => set("notes")(e.target.value)} />
          </div>
        </details>

        <FormError>{error}</FormError>
        <div className={styles.actions}>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          {reading && !to ? (
            <Confirm label="Delete this reading" question="Delete this reading, with its rating and thoughts? The book stays." onYes={() => run(() => deleteReading(reading.id), onClose)} />
          ) : null}
        </div>
      </form>
    </Sheet>
  );
}
