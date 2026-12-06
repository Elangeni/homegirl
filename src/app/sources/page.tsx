import type { Metadata } from "next";
import { Suspense } from "react";
import { requireOwner } from "@/lib/auth";
import { enrichmentStatus } from "@/lib/enrich/status";
import { intakeStatus } from "@/lib/intake/status";
import { ravelryStatus } from "@/lib/ravelry/status";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Notice } from "@/ui/Notice";
import { BackLink } from "@/ui/BackLink";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { EnrichPanel } from "./EnrichPanel";
import { RavelryPanel } from "./RavelryPanel";
import { SeedImportForm } from "./SeedImportForm";
import { TakeoutForm } from "./TakeoutForm";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Sources" };

async function SeedRowCount() {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  const { count } = (await supabase
    ?.from("sources")
    .select("id", { count: "exact", head: true })
    .eq("kind", "seed_csv_row")) ?? { count: 0 };
  return (
    <p className={styles.text}>
      {count ? `${count} seed rows imported so far.` : "Nothing imported yet."} Running the same file again changes nothing.
    </p>
  );
}

const TRIGGER: Record<string, string> = { manual: "From this page", scheduled: "Daily schedule", backfill: "Backfill" };

function when(iso: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles" }).format(new Date(iso));
}

async function EnrichmentStatusPanel() {
  const status = await enrichmentStatus();
  if (!status) return null;
  const { total, withCover, withLineDrawing, states, lastSuccess, lastScheduled, recent } = status;
  const stats: [string, number, string][] = [
    ["With a cover", withCover, `of ${total}`],
    ["With a line drawing", withLineDrawing, `of ${total}`],
    ["Waiting for lookup", states.due + states.retry_later, states.retry_later ? `${states.retry_later} retry tomorrow` : "next run"],
    ["Waiting in review", states.in_review, "possible matches"],
    ["Not found (gave up)", states.gave_up, "after 3 tries"],
    ["No lookup for designer", states.unsupported, "add by hand"],
  ];
  const latestBlocked = recent.find((r) => Object.keys(r.blocked ?? {}).length)?.blocked ?? {};
  return (
    <div className={styles.status}>
      <dl className={styles.stats}>
        {stats.map(([label, value, note]) => (
          <div key={label} className={styles.stat}>
            <dt>{label}</dt>
            <dd>
              <span className={styles.statValue}>{value}</span> <span className={styles.statNote}>{note}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className={styles.text}>
        {lastSuccess
          ? `Last successful run: ${when(lastSuccess.finished_at ?? lastSuccess.started_at)} (${TRIGGER[lastSuccess.trigger] ?? lastSuccess.trigger}).`
          : "Enrichment hasn’t run yet."}{" "}
        {lastScheduled
          ? `The daily schedule last ran ${when(lastScheduled.started_at)}.`
          : "The daily schedule hasn’t run yet (it needs two settings in Vercel; see docs/setup.md)."}
      </p>
      {Object.keys(latestBlocked).length ? (
        <Notice tone="delayed" tag="Site refused" title="Some shops refused automated requests">
          {Object.entries(latestBlocked)
            .map(([label, detail]) => `${label}: ${detail}`)
            .join(" ")}{" "}
          Their patterns are skipped until the next run; covers can be added by hand.
        </Notice>
      ) : null}
      {recent.length ? (
        <details className={styles.runs}>
          <summary>Recent runs</summary>
          <ul className={styles.runList}>
            {recent.map((r) => (
              <li key={r.id}>
                {when(r.started_at)} · {TRIGGER[r.trigger] ?? r.trigger} ·{" "}
                {r.status === "failed"
                  ? `failed: ${r.error ?? "unknown error"}`
                  : r.status === "running"
                    ? "running or stopped early"
                    : `${r.processed} looked up, ${r.matched} matched, ${r.covers} covers, ${r.not_found} not found${r.image_failures ? `, ${r.image_failures} images failed` : ""}`}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

async function IntakePanel() {
  const status = await intakeStatus();
  if (!status) return null;
  const { address, configured, recognized, received, read, ignored, updates, waiting, failed, unreadable, forwarding, lastNightly, model } =
    status;
  const ready = Boolean(address && configured.webhook && configured.api);
  const stats: [string, number, string][] = [
    ["Emails received", received, "since setup"],
    ["Receipts read", read, "orders and patterns filed"],
    ["Shipping emails", updates, "kept for Deliveries"],
    ["Ignored", ignored, "not purchases"],
    ["Waiting", waiting, "next run"],
    ["Unreadable", unreadable.length, "not read yet"],
    ["Failed", failed, "retried with backoff"],
  ];
  const nightly = lastNightly
    ? lastNightly.status === "failed"
      ? `The nightly run on ${when(lastNightly.started_at)} failed: ${lastNightly.error ?? "unknown error"}.`
      : lastNightly.status === "running"
        ? `The nightly run started ${when(lastNightly.started_at)} and is running or stopped early.`
        : `Last nightly run: ${when(lastNightly.finished_at ?? lastNightly.started_at)}.`
    : "The nightly run hasn’t happened yet.";
  return (
    <div className={styles.status}>
      {ready ? (
        <p className={styles.text}>
          Forwarding address: <strong>{address}</strong>. Gmail filters send pattern receipts and order emails here.
        </p>
      ) : (
        <Notice tone="delayed" tag="Setup needed" title="Live intake isn’t connected yet">
          Still to set in Vercel:{" "}
          {[
            !address && "the forwarding address (HOMEGIRL_INBOUND_ADDRESS)",
            !configured.webhook && "the webhook secret (RESEND_WEBHOOK_SECRET)",
            !configured.api && "the Resend API key (RESEND_API_KEY)",
          ]
            .filter(Boolean)
            .join(", ")}
          . See docs/setup.md, “Live intake”.
        </Notice>
      )}
      {forwarding ? (
        <Notice tag="Confirm forwarding" title="Gmail asked to confirm forwarding">
          {forwarding.confirmUrl ? (
            <>
              <a href={forwarding.confirmUrl} rel="noreferrer noopener" target="_blank">
                Open Gmail’s confirmation link
              </a>
              {forwarding.code ? " or enter " : "."}
            </>
          ) : (
            "Enter "
          )}
          {forwarding.code ? (
            <>
              the code <strong>{forwarding.code}</strong> in Gmail’s forwarding settings.
            </>
          ) : null}
        </Notice>
      ) : null}
      <dl className={styles.stats}>
        {stats.map(([label, value, note]) => (
          <div key={label} className={styles.stat}>
            <dt>{label}</dt>
            <dd>
              <span className={styles.statValue}>{value}</span> <span className={styles.statNote}>{note}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className={styles.text}>
        {nightly} Recognized: {recognized.map((r) => r.description).join("; ")}.{" "}
        {model.on
          ? `Anything else is read by Claude Haiku: US$${model.spentUsd.toFixed(2)} of US$${model.capUsd.toFixed(2)} used this month.`
          : "Anything else waits under Unreadable until the Claude Haiku reader is set up (ANTHROPIC_API_KEY)."}{" "}
        Emails that aren’t pattern purchases are deleted, and only counted.
      </p>
      {unreadable.length ? (
        <details className={styles.runs}>
          <summary>Unreadable emails</summary>
          <ul className={styles.runList}>
            {unreadable.map((u) => (
              <li key={u.id}>
                {u.receivedAt ? `${when(u.receivedAt)} · ` : ""}
                {u.from ?? "unknown sender"} · {u.subject || "(no subject)"}
                {u.reason ? ` · ${u.reason}` : ""}
              </li>
            ))}
          </ul>
          <p className={styles.text}>
            Each one becomes a sanitized test fixture so a parser can learn its layout; nothing is guessed meanwhile.
          </p>
        </details>
      ) : null}
    </div>
  );
}

async function RavelrySection() {
  const status = await ravelryStatus();
  if (!status) return null;
  const { configured, filed, patterns, lastRun } = status;
  if (!configured) {
    return (
      <Notice tone="delayed" tag="Setup needed" title="Ravelry isn’t connected yet">
        Still to set in Vercel: RAVELRY_API_USERNAME, RAVELRY_API_PASSWORD and RAVELRY_USERNAME. See docs/setup.md, “Ravelry”.
      </Notice>
    );
  }
  const s = lastRun?.summary;
  return (
    <div className={styles.status}>
      <dl className={styles.stats}>
        {(
          [
            ["Library items filed", filed, s ? `of ${s.libraryItems} on Ravelry` : "so far"],
            ["Patterns from Ravelry", patterns, "in the library"],
            ["Still to file", s?.remaining ?? 0, s?.remaining ? "next run continues" : "all caught up"],
          ] as [string, number, string][]
        ).map(([label, value, note]) => (
          <div key={label} className={styles.stat}>
            <dt>{label}</dt>
            <dd>
              <span className={styles.statValue}>{value}</span> <span className={styles.statNote}>{note}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className={styles.text}>
        {lastRun
          ? lastRun.error
            ? `The sync on ${when(lastRun.at)} failed: ${lastRun.error.replace(/^Ravelry: /, "")}`
            : `Last synced ${when(lastRun.at)}: ${s?.processed ?? 0} items filed, ${s?.newPatterns ?? 0} new patterns, ${s?.covers ?? 0} covers.`
          : "It hasn’t run on its own yet; it runs with the nightly run, or now with the button."}
      </p>
      <RavelryPanel configured={configured} />
    </div>
  );
}

export default function SourcesPage() {
  return (
    <>
      <SystemBar />
      <PageContent>
        <BackLink href="/settings">Settings</BackLink>
        <PageHeader eyebrow="Settings" title="Sources." />
        <div className={styles.body}>
          <section className={styles.section} aria-labelledby="seed-heading">
            <h2 id="seed-heading" className={styles.heading}>
              Seed catalog
            </h2>
            <p className={styles.text}>
              The pattern list exported from Gmail. Each row is kept as a source; the file itself isn’t stored.
            </p>
            <Suspense fallback={<p className={styles.text}>&nbsp;</p>}>
              <SeedRowCount />
            </Suspense>
            <SeedImportForm />
          </section>
          <section className={styles.section} aria-labelledby="enrich-heading">
            <h2 id="enrich-heading" className={styles.heading}>
              Covers and details
            </h2>
            <p className={styles.text}>
              Looks each pattern up on its designer’s site or the Big 4 catalog, by pattern number or exact name. Exact
              matches fill blank fields and save the cover; near matches wait in Review imports. Your own edits are never
              changed. It runs once a day on its own; the button runs it now.
            </p>
            <Suspense fallback={<p className={styles.text}>&nbsp;</p>}>
              <EnrichmentStatusPanel />
            </Suspense>
            <EnrichPanel />
          </section>
          <section className={styles.section} aria-labelledby="intake-heading">
            <h2 id="intake-heading" className={styles.heading}>
              Live intake
            </h2>
            <p className={styles.text}>
              Pattern receipts forwarded from Gmail are read and filed into the library, usually within a minute and
              always by the next morning. Only the receipt is kept, privately; pattern files stay where you bought them.
            </p>
            <Suspense fallback={<p className={styles.text}>&nbsp;</p>}>
              <IntakePanel />
            </Suspense>
          </section>
          <section className={styles.section} aria-labelledby="takeout-heading">
            <h2 id="takeout-heading" className={styles.heading}>
              Email history
            </h2>
            <p className={styles.text}>
              Brings in patterns bought before live intake, from a Google Takeout export of your mail. Your browser reads
              the file and sends only the emails that look like pattern purchases; the rest never leave your computer.
              They’re read by the same readers as new receipts, a batch each night, and show under Live intake while
              they wait. An email that was also forwarded is only counted once.
            </p>
            <TakeoutForm />
          </section>
          <section className={styles.section} aria-labelledby="ravelry-heading">
            <h2 id="ravelry-heading" className={styles.heading}>
              Ravelry
            </h2>
            <p className={styles.text}>
              Your Ravelry library is checked every night, so knitting and crochet patterns you buy or add there arrive
              even without an email. Details and the cover come from the pattern’s Ravelry page; PDFs stay in your Ravelry
              library and are linked, not copied. Homegirl only reads from Ravelry, never changes anything there.
            </p>
            <Suspense fallback={<p className={styles.text}>&nbsp;</p>}>
              <RavelrySection />
            </Suspense>
          </section>
        </div>
      </PageContent>
    </>
  );
}
