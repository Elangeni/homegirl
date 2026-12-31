"use client";

import { useState } from "react";
import type { RowNote, SheetSync as Current, SyncReport } from "@/lib/bookshelf/sheet/sync";
import { isYear } from "@/lib/bookshelf/model";
import type { Target } from "@/lib/bookshelf/import/plan";
import { Button } from "@/ui/Button";
import { Confirm } from "@/ui/Confirm";
import { LocalDate } from "@/ui/LocalDate";
import { TextField } from "@/ui/TextField";
import { useAct } from "@/ui/useAct";
import { chooseSheet, readGoogleSheet, stopSync, syncNow, type ReadSheet } from "../actions";
import { FormError } from "../_ui/fields";
import styles from "./data.module.css";
import { Mapping } from "./ImportWizard";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const linkTo = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

/** Keeps The Bookshelf up to date from the owner's Google Sheet. The sheet is only ever read. */
export function SheetSync({ shareWith, current }: { shareWith: string | null; current: Current | null }) {
  const [link, setLink] = useState("");
  const [sheet, setSheet] = useState<ReadSheet | null>(null);
  const opening = useAct();
  const saving = useAct();
  const [going, setGoing] = useState<{ added: number; updated: number; remaining: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = (address: string) => opening.run(() => readGoogleSheet(address), setSheet);
  const sync = async () => {
    setError(null);
    let so = { added: 0, updated: 0, remaining: 0 };
    setGoing(so);
    // Each call works for a while and says what's left.
    for (let left = Infinity; ; ) {
      const r = await syncNow().catch(() => ({ ok: false as const, error: "Couldn’t reach Homegirl. What came over so far is safe." }));
      if (!r.ok) {
        setError(r.error);
        break;
      }
      if (!r.value) break;
      const { report, status } = r.value;
      so = { added: so.added + report.added, updated: so.updated + report.updated, remaining: report.remaining };
      setGoing(so);
      if (status === "done" || report.remaining >= left) break;
      left = report.remaining;
    }
    setGoing(null);
  };

  if (sheet) {
    const at = current && current.spreadsheetId === sheet.spreadsheetId ? sheet.tabIds.indexOf(current.tabId) : -1;
    const { columns, ...rest } = current?.settings ?? { columns: {} };
    return (
      <Mapping
        file={{ ...sheet, name: sheet.title }}
        onRestart={() => setSheet(null)}
        sync={{
          saved: current && at >= 0 ? { ...(rest as Current["settings"]), sheet: at, columns: columns as Record<string, Target> } : null,
          busy: saving.busy,
          error: saving.error,
          onChoose: ({ sheet: chosen, ...settings }) =>
            saving.run(
              () => chooseSheet({ spreadsheetId: sheet.spreadsheetId, title: sheet.title, tabId: sheet.tabIds[chosen], tabName: sheet.sheets[chosen].name, settings }),
              () => {
                setSheet(null);
                void sync();
              },
            ),
        }}
      />
    );
  }

  if (!shareWith)
    return (
      <div className={styles.upload}>
        <p>Keep your reading tracker in Google Sheets, and The Bookshelf can update itself from it once a day.</p>
        <p className={styles.quiet}>Homegirl needs its own Google key first. The steps are in docs/setup.md, under “Syncing your Google Sheet”. {current ? "Your sheet’s settings are saved, and syncing starts again once the key is back." : ""}</p>
      </div>
    );

  if (!current)
    return (
      <form
        className={styles.upload}
        onSubmit={(e) => {
          e.preventDefault();
          open(link);
        }}
      >
        <p>Keep updating your tracker in Google Sheets, and The Bookshelf brings in what’s new once a day. Your sheet is only read, never changed.</p>
        <ol className={styles.plain}>
          <li>
            In Google Sheets, choose Share and add <strong className={styles.address}>{shareWith}</strong> as a Viewer.
          </li>
          <li>Paste the sheet’s link here.</li>
        </ol>
        <TextField label="Link to your sheet" type="url" className={styles.linkField} placeholder="https://docs.google.com/spreadsheets/…" value={link} onChange={(e) => setLink(e.target.value)} />
        <FormError>{opening.error}</FormError>
        <Button type="submit" disabled={opening.busy || !link.trim()}>
          {opening.busy ? "Opening…" : "Open the sheet"}
        </Button>
      </form>
    );

  const report = current.lastReport;
  return (
    <div className={styles.wizard}>
      <p>
        Syncing{" "}
        <a className={styles.link} href={linkTo(current.spreadsheetId)} target="_blank" rel="noreferrer">
          {current.title}
        </a>{" "}
        once a day, from {isYear(current.tabName) ? "every page named for a year" : `the page “${current.tabName}”`}.
      </p>
      <div role="status">
        {going ? (
          <p>
            Syncing… {count(going.added, "book or reading", "books and readings")} added, {going.updated} updated{going.remaining ? `, ${count(going.remaining, "row")} to go` : ""}.
          </p>
        ) : current.lastRunAt && report ? (
          <p>
            <LastRun at={current.lastRunAt} status={current.lastStatus} report={report} />
          </p>
        ) : (
          <p>It hasn’t synced yet.</p>
        )}
      </div>
      <FormError>{going ? null : (error ?? opening.error ?? saving.error)}</FormError>
      <div className={styles.row}>
        <Button disabled={going !== null} onClick={sync}>
          {going ? "Syncing…" : "Sync now"}
        </Button>
        <Button variant="quiet" disabled={going !== null || opening.busy} onClick={() => open(linkTo(current.spreadsheetId))}>
          {opening.busy ? "Opening…" : "Change settings"}
        </Button>
        <Confirm label="Stop syncing" question="Stop syncing this sheet? Your books and readings stay here." yes="Stop syncing" busy={saving.busy} onYes={() => saving.run(stopSync)} />
      </div>
      {report && !going ? (
        <>
          <Notes title={`${count(report.attention.length, "row needs", "rows need")} a look`} notes={report.attention} open />
          <Notes title={`${count(report.kept.length, "row")} where your edits here were kept`} notes={report.kept} />
          {report.gone ? <p className={styles.quiet}>{count(report.gone, "row is", "rows are")} no longer in your sheet. The books stay here; remove them yourself if you’d like them gone.</p> : null}
        </>
      ) : null}
    </div>
  );
}

function LastRun({ at, status, report }: { at: string; status: Current["lastStatus"]; report: SyncReport }) {
  const on = <LocalDate iso={at} />;
  if (status === "failed")
    return (
      <>
        The last sync, on {on}, didn’t work. {report.error}
      </>
    );
  const did = report.added || report.updated ? `${report.added} added, ${report.updated} updated` : "nothing new";
  return (
    <>
      Last synced {on}: {did}.{status === "partial" ? ` ${count(report.remaining, "row")} still to go; Sync now carries on.` : ""}
    </>
  );
}

function Notes({ title, notes, open }: { title: string; notes: RowNote[]; open?: boolean }) {
  if (!notes.length) return null;
  return (
    <details className={styles.fold} open={open}>
      <summary>{title}</summary>
      <ul className={styles.plain}>
        {notes.map((n, i) => (
          <li key={i}>
            {n.row ? (
              <>
                <strong>{n.title || "(no title)"}</strong> ({n.page}, row {n.row}).{" "}
              </>
            ) : null}
            {n.message}
          </li>
        ))}
      </ul>
    </details>
  );
}
