"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  ROW_STATUSES,
  TARGETS,
  columnNames,
  guessDateOrder,
  guessHeaderRow,
  guessMapping,
  planImport,
  type Action,
  type ImportOptions,
  type PlannedRow,
  type RowStatus,
  type Target,
} from "@/lib/bookshelf/import/plan";
import type { RowOutcome } from "@/lib/bookshelf/import/run";
import { formatDate, isYear } from "@/lib/bookshelf/model";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { importRows, readImportFile, type ReadFile } from "../actions";
import { Check, FormError, Select } from "../_ui/fields";
import forms from "../_ui/forms.module.css";
import { useAct } from "@/ui/useAct";
import styles from "./data.module.css";

const MAX_FILE = 3.5 * 1024 * 1024;
const ACTIONS: { value: Action; label: string }[] = [
  { value: "new", label: "New books" },
  { value: "add", label: "Added to books you have" },
  { value: "skip", label: "Skipped" },
  { value: "error", label: "Need attention" },
];
const PER_PAGE = 50;

export function ImportWizard() {
  const [file, setFile] = useState<(ReadFile & { name: string }) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, run, setError } = useAct();
  if (file) return <Mapping file={file} onRestart={() => setFile(null)} />;

  return (
    <form
      className={styles.upload}
      onSubmit={(e) => {
        e.preventDefault();
        const chosen = input.current?.files?.[0];
        if (!chosen) return setError("Choose a CSV or XLSX file first.");
        if (chosen.size > MAX_FILE) return setError("That file is over 3.5 MB. Export just the sheet with your books as a CSV.");
        const form = new FormData();
        form.set("file", chosen);
        run(() => readImportFile(form), (read) => setFile({ ...read, name: chosen.name }));
      }}
    >
      <p>In Google Sheets, open your tracker and choose File → Download → Microsoft Excel or CSV. Then choose that file here. Nothing is saved until you’ve seen a preview.</p>
      <label className={styles.file}>
        <span>Your spreadsheet</span>
        <input ref={input} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
      </label>
      <FormError>{error}</FormError>
      <Button type="submit" disabled={busy}>
        {busy ? "Reading…" : "Read the file"}
      </Button>
    </form>
  );
}

/** Guesses from the data: a rating over 10 means out of 100, and dates go by whichever order reads more of them. */
function guessOptions(mapping: Target[], rows: string[][]): Pick<ImportOptions, "ratingScale" | "dateOrder"> {
  const column = (t: Target) => (mapping.includes(t) ? rows.map((r) => r[mapping.indexOf(t)] ?? "") : []);
  const top = Math.max(0, ...column("rating").filter((v) => !v.includes("/")).map((v) => Number.parseFloat(v.replace(",", "."))).filter(Number.isFinite));
  const dates = [...column("started"), ...column("finished")];
  return { ratingScale: top > 10 ? 100 : top > 5 ? 10 : 5, dateOrder: guessDateOrder(dates) };
}

type Setup = { sheet: number; headerRow: number; options: ImportOptions };
function setUp(file: ReadFile, sheet: number, headerRow?: number): Setup {
  const rows = file.sheets[sheet].rows;
  const at = headerRow ?? guessHeaderRow(rows);
  const mapping = guessMapping(rows[at] ?? []);
  return { sheet, headerRow: at, options: { mapping, ...guessOptions(mapping, rows.slice(at + 1)), defaultStatus: "finished", statusWords: {}, keepRepeats: false } };
}

/** The sheet that looks most like a list of books. */
function likeliest(file: ReadFile): number {
  const scores = file.sheets.map((s) => {
    const mapping = guessMapping(s.rows[guessHeaderRow(s.rows)] ?? []);
    return (mapping.includes("title") ? 100_000 : 0) + mapping.filter((t) => t !== "ignore").length * 1000 + Math.min(999, s.rows.length);
  });
  return scores.indexOf(Math.max(...scores));
}

/** Column settings chosen for a sheet that keeps syncing, by column name. */
export type Chosen = { sheet: number; headerRow: number; columns: Record<string, Target> } & Omit<ImportOptions, "mapping">;
type Syncing = { saved: Chosen | null; busy: boolean; error: string | null; onChoose: (chosen: Chosen) => void };

function fromSaved(file: ReadFile, { sheet, headerRow, columns, ...options }: Chosen): Setup {
  const rows = file.sheets[sheet].rows;
  const names = columnNames(rows[headerRow - 1] ?? [], Math.max(0, ...rows.map((r) => r.length)));
  return { sheet, headerRow: headerRow - 1, options: { ...options, mapping: names.map((n) => columns[n] ?? "ignore") } };
}

/** Matching columns and previewing, for a one-time import or (with sync) a sheet that's read every day. */
export function Mapping({ file, onRestart, sync }: { file: ReadFile & { name: string }; onRestart: () => void; sync?: Syncing }) {
  const begin = (sheet: number, headerRow?: number): Setup => {
    const fresh = setUp(file, sheet, headerRow);
    // A daily sync can catch a row half typed; it isn't finished until the sheet says so.
    return sync ? { ...fresh, options: { ...fresh.options, defaultStatus: "shelf" } } : fresh;
  };
  const [setup, setSetup] = useState(() => (sync?.saved ? fromSaved(file, sync.saved) : begin(likeliest(file))));
  const [importing, setImporting] = useState(false);
  const { options } = setup;
  const setOptions = (part: Partial<ImportOptions>) => setSetup((s) => ({ ...s, options: { ...s.options, ...part } }));
  const rows = file.sheets[setup.sheet].rows;
  const header = useMemo(() => rows[setup.headerRow] ?? [], [rows, setup.headerRow]);
  const body = useMemo(() => rows.map((cells, i) => ({ row: i + 1, cells })).slice(setup.headerRow + 1).filter((r) => r.cells.some((c) => c.trim())), [rows, setup.headerRow]);
  const names = columnNames(header, Math.max(header.length, ...body.slice(0, 200).map((r) => r.cells.length)));
  const plan = useMemo(() => planImport(header, body, options, file.existing, new Set(file.importedKeys)), [header, body, options, file]);

  const twice = TARGETS.filter((t) => t.value !== "ignore" && options.mapping.filter((m) => m === t.value).length > 1);
  const noTitle = !options.mapping.includes("title");
  // Statuses stay listed once explained, so an answer can be changed.
  const odd = [...new Set([...plan.unknownStatuses.map((s) => s.toLowerCase()), ...Object.keys(options.statusWords)])].sort();
  const saving = plan.rows.filter((r) => r.action === "new" || r.action === "add").length;

  if (importing) return <Importing file={file.name} rows={plan.rows} mapping={{ sheet: file.sheets[setup.sheet].name, headerRow: setup.headerRow + 1, ...options, columns: Object.fromEntries(names.map((n, i) => [n, options.mapping[i] ?? "ignore"])) }} onBack={() => setImporting(false)} onRestart={onRestart} />;

  return (
    <div className={styles.wizard}>
      <p>
        <strong>{file.name}</strong>{" "}
        <button type="button" className={forms.textButton} onClick={onRestart}>
          {sync ? "Go back" : "Choose a different file"}
        </button>
      </p>
      <div className={styles.settings}>
        {file.sheets.length > 1 ? <Select label="Sheet" options={file.sheets.map((s, i) => ({ value: String(i), label: `${s.name} (${s.rows.length} rows)` }))} value={String(setup.sheet)} onChange={(v) => setSetup(begin(Number(v)))} /> : null}
        <TextField
          label="Row with the column names"
          type="number"
          min={1}
          max={rows.length}
          value={setup.headerRow + 1}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isInteger(n) && n >= 1 && n <= rows.length) setSetup(begin(setup.sheet, n - 1));
          }}
        />
      </div>

      {sync && isYear(file.sheets[setup.sheet].name) ? <p>Every page named for a year will be synced with these settings, including new ones you add later. The other pages are left out. A book you finished or put down without a date is counted in its page’s year.</p> : null}

      <h3 className={styles.step}>What each column is</h3>
      <p className={styles.quiet}>These are guesses from your column names. Check them. Columns you don’t import are still kept, word for word, in the import record.</p>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Your column</th>
              <th scope="col">For example</th>
              <th scope="col">Bring it in as</th>
            </tr>
          </thead>
          <tbody>
            {names.map((name, i) => {
              const sample = body.find((r) => r.cells[i]?.trim())?.cells[i] ?? "";
              return (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td className={styles.sample}>{sample.length > 70 ? `${sample.slice(0, 70)}…` : sample || "(empty)"}</td>
                  <td>
                    <select
                      aria-label={`Bring in ${name} as`}
                      value={options.mapping[i] ?? "ignore"}
                      onChange={(e) => setOptions({ mapping: names.map((_, j) => (j === i ? (e.target.value as Target) : (options.mapping[j] ?? "ignore"))) })}
                    >
                      {TARGETS.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <FormError>
        {noTitle ? "Say which column is the title." : twice.length ? `Two columns are both set to ${twice.map((t) => t.label.toLowerCase()).join(" and ")}. Choose one for each.` : null}
      </FormError>

      <h3 className={styles.step}>How to read it</h3>
      <div className={styles.settings}>
        <Select label="Ratings are out of" options={[5, 10, 100].map((n) => ({ value: String(n), label: String(n) }))} value={String(options.ratingScale)} onChange={(v) => setOptions({ ratingScale: Number(v) as 5 })} />
        <Select
          label="Dates like 3/4/2024 mean"
          options={[
            { value: "mdy", label: "March 4 (month first)" },
            { value: "dmy", label: "3 April (day first)" },
          ]}
          value={options.dateOrder}
          onChange={(v) => setOptions({ dateOrder: v as "mdy" })}
        />
        <Select label="A row with no status, dates or rating is" options={ROW_STATUSES} value={options.defaultStatus} onChange={(v) => setOptions({ defaultStatus: v as RowStatus })} />
      </div>
      {odd.length ? (
        <>
          <p>Your tracker uses some statuses I don’t know. What do they mean?</p>
          <div className={styles.settings}>
            {odd.map((word) => (
              <Select
                key={word}
                label={`“${word}”`}
                blank="Choose what it means"
                options={ROW_STATUSES}
                value={options.statusWords[word] ?? ""}
                onChange={(v) => {
                  const statusWords = { ...options.statusWords };
                  if (v) statusWords[word] = v as RowStatus;
                  else delete statusWords[word];
                  setOptions({ statusWords });
                }}
              />
            ))}
          </div>
        </>
      ) : null}
      <Check label="Rows that repeat a book with the same dates are separate rereads" hint="Leave this off if they’re accidental copies." checked={options.keepRepeats} onChange={(keepRepeats) => setOptions({ keepRepeats })} />

      <h3 className={styles.step}>Preview</h3>
      {noTitle ? <p className={styles.quiet}>Choose the title column to see it.</p> : <Preview rows={plan.rows} />}
      <div className={forms.actions}>
        {sync ? (
          <Button
            disabled={noTitle || twice.length > 0 || sync.busy}
            onClick={() => {
              const { mapping, ...rest } = options;
              sync.onChoose({ ...rest, sheet: setup.sheet, headerRow: setup.headerRow + 1, columns: Object.fromEntries(names.flatMap((n, i) => (mapping[i] && mapping[i] !== "ignore" ? [[n, mapping[i]]] : []))) });
            }}
          >
            {sync.busy ? "Saving…" : "Sync this sheet every day"}
          </Button>
        ) : (
          <Button disabled={noTitle || twice.length > 0 || !saving} onClick={() => setImporting(true)}>
            {saving ? `Import ${saving} row${saving === 1 ? "" : "s"}` : "Nothing to import"}
          </Button>
        )}
        <Button variant="quiet" onClick={onRestart}>
          Cancel
        </Button>
      </div>
      {sync ? <FormError>{sync.error}</FormError> : null}
    </div>
  );
}

function Preview({ rows }: { rows: PlannedRow[] }) {
  const [only, setOnly] = useState<Action | "all">("all");
  const [page, setPage] = useState(0);
  const shown = only === "all" ? rows : rows.filter((r) => r.action === only);
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const at = Math.min(page, pages - 1);
  return (
    <>
      <div className={styles.tabs} role="group" aria-label="Show">
        {[{ value: "all" as const, label: "All rows" }, ...ACTIONS].map((a) => (
          <button key={a.value} type="button" aria-pressed={only === a.value} onClick={() => (setOnly(a.value), setPage(0))}>
            {a.label} <span>{a.value === "all" ? rows.length : rows.filter((r) => r.action === a.value).length}</span>
          </button>
        ))}
      </div>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label="Preview of the import">
        <table className={styles.table}>
          <thead>
            <tr>
              {["Row", "Book", "Status", "Rating", "Finished", "What happens"].map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((r) => (
              <tr key={r.row} data-action={r.action}>
                <td>{r.row}</td>
                <td>
                  <strong>{r.title || "(no title)"}</strong>
                  {r.author ? <small>{r.author}</small> : null}
                </td>
                <td>{r.action === "error" ? "" : ROW_STATUSES.find((s) => s.value === r.status)?.label}</td>
                <td>{r.rating ?? ""}</td>
                <td>{formatDate(r.ended, { short: true })}</td>
                <td>
                  {ACTIONS.find((a) => a.value === r.action)!.label.replace("books", "book").replace("Need", "Needs").replace("Added to book you have", "Added to a book you have")}
                  {r.notes.length ? <small>{r.notes.join(" ")}</small> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <div className={forms.actions}>
          <Button variant="quiet" disabled={at === 0} onClick={() => setPage(at - 1)}>
            Earlier rows
          </Button>
          <span>
            Page {at + 1} of {pages}
          </span>
          <Button variant="quiet" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>
            Later rows
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** Small enough to send: at most 50 rows, or about a megabyte of writing. */
function nextBatch(rows: PlannedRow[], from: number): PlannedRow[] {
  const batch: PlannedRow[] = [];
  let size = 0;
  for (const r of rows.slice(from, from + 50)) {
    size += JSON.stringify(r).length;
    if (batch.length && size > 1_000_000) break;
    batch.push(r);
  }
  return batch;
}

function Importing({ file, rows, mapping, onBack, onRestart }: { file: string; rows: PlannedRow[]; mapping: Record<string, unknown>; onBack: () => void; onRestart: () => void }) {
  const [importId] = useState(() => crypto.randomUUID());
  const [outcomes, setOutcomes] = useState<RowOutcome[]>([]);
  const [state, setState] = useState<"ready" | "going" | "stuck" | "done">("ready");
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setState("going");
    setError(null);
    let done = outcomes;
    while (done.length < rows.length) {
      const batch = nextBatch(rows, done.length);
      const r = await importRows({
        importId,
        fileName: file,
        mapping,
        rows: batch.map(({ row, action, notes, raw, book, reading, tbr, importKey }) => ({ row, action, notes, raw, book, reading, tbr, importKey })),
      }).catch(() => ({ ok: false as const, error: "Couldn’t reach Homegirl. What’s been imported so far is safe; carry on when you’re connected." }));
      if (!r.ok) {
        setError(r.error);
        setState("stuck");
        return;
      }
      done = [...done, ...r.value];
      setOutcomes(done);
    }
    setState("done");
  };

  const count = (o: RowOutcome["outcome"]) => outcomes.filter((x) => x.outcome === o).length;
  const left = outcomes.filter((o) => o.outcome !== "imported");
  const attention = rows.filter((r) => r.action === "error").length;
  if (state === "ready")
    return (
      <div className={styles.wizard}>
        <p>
          Ready to bring in {rows.filter((r) => r.action === "new" || r.action === "add").length} rows from <strong>{file}</strong>. {attention ? `${attention} need${attention === 1 ? "s" : ""} attention and won’t be imported; you can fix ${attention === 1 ? "it" : "them"} in your sheet and import again. ` : ""}Importing twice never makes copies.
        </p>
        <div className={forms.actions}>
          <Button onClick={go}>Import now</Button>
          <Button variant="quiet" onClick={onBack}>
            Back to the preview
          </Button>
        </div>
      </div>
    );
  return (
    <div className={styles.wizard}>
      {state === "done" ? (
        <p role="status" className={styles.summary}>
          Done. {count("imported")} imported, {count("skipped")} skipped, {count("failed")} not imported.
        </p>
      ) : (
        <>
          <p role="status">
            {outcomes.length} of {rows.length} rows done.
          </p>
          <progress className={styles.progress} value={outcomes.length} max={rows.length} aria-label="Rows imported" />
        </>
      )}
      <FormError>{error}</FormError>
      {state === "stuck" ? <Button onClick={go}>Carry on</Button> : null}
      {state === "done" ? (
        <>
          {left.length ? (
            <div className={styles.scroll} tabIndex={0} role="region" aria-label="Rows that weren’t imported">
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">Book</th>
                    <th scope="col">What happened</th>
                  </tr>
                </thead>
                <tbody>
                  {[...left].sort((a, b) => Number(a.outcome === "skipped") - Number(b.outcome === "skipped") || a.row - b.row).map((o) => (
                    <tr key={o.row}>
                      <td>{o.row}</td>
                      <td>{rows.find((r) => r.row === o.row)?.title || "(no title)"}</td>
                      <td>
                        {o.outcome === "skipped" ? "Skipped" : "Not imported"}
                        {o.message ? <small>{o.message}</small> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p>Every row’s original words are kept with your data, imported or not. Covers and other missing details can be looked up below.</p>
          <div className={forms.actions}>
            <Link href="/bookshelf/library" className={styles.link}>
              See your library
            </Link>
            <Button variant="quiet" onClick={onRestart}>
              Import another file
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
