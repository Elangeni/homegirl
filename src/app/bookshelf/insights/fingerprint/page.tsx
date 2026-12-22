import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { fingerprint, patternSentence, type Pattern, type PatternKind } from "@/lib/bookshelf/fingerprint";
import { loadShelf } from "@/lib/bookshelf/data";
import { ASPECTS, formatDate, labelOf, type ShelfBook } from "@/lib/bookshelf/model";
import { readTerms, shelfClient } from "@/lib/bookshelf/server";
import { MIN_READS, THEMES, THEME_LABELS, buildDigest, latestSynthesis, loadFeedback, monthSpend, synthesisCap, synthesisFromEnv } from "@/lib/bookshelf/synthesis";
import { BackLink } from "@/ui/BackLink";
import { ButtonLink } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Empty, Loading, Section, ShelfHeader } from "../../_ui/Page";
import { AskClaude, ClaimAnswer, UndoAnswer } from "./FingerprintTools";
import styles from "./fingerprint.module.css";

export const metadata: Metadata = { title: "Reading fingerprint" };
// Asking Claude can take a couple of minutes.
export const maxDuration = 300;

const GROUPS: { kinds: PatternKind[]; title: string }[] = [
  { kinds: ["enjoy"], title: "What tends to work for you" },
  { kinds: ["rare_but_loved"], title: "Rarely read, highly rated" },
  { kinds: ["often_not_loved"], title: "Often read, less often loved" },
  { kinds: ["avoid"], title: "What tends to fall flat" },
  { kinds: ["abandon"], title: "What you tend to put down" },
];

function Strength({ value }: { value: "strong" | "tentative" }) {
  return (
    <span className={styles.strength} data-strong={value === "strong" || undefined}>
      {value === "strong" ? "Strong" : "Tentative"}
    </span>
  );
}

function Evidence({ ids, books }: { ids: string[]; books: Map<string, ShelfBook> }) {
  const known = ids.flatMap((id) => (books.has(id) ? [books.get(id)!] : []));
  return (
    <details className={styles.evidence}>
      <summary>
        {known.length} book{known.length === 1 ? "" : "s"} behind this
      </summary>
      <ul>
        {known.map((b) => (
          <li key={b.id}>
            <Link href={`/bookshelf/books/${b.id}`}>{b.title}</Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

async function Fingerprint() {
  const { supabase } = await shelfClient();
  const [shelf, terms, feedback, spent] = await Promise.all([loadShelf(supabase, { words: true }), readTerms(), loadFeedback(supabase), monthSpend(supabase)]);
  const last = await latestSynthesis(supabase, feedback);
  const print = fingerprint(shelf, terms, new Set(feedback.map((f) => f.claimKey)));
  const books = new Map(shelf.map((b) => [b.id, b]));
  const digest = buildDigest(shelf, feedback);
  const configured = synthesisFromEnv() !== null;

  if (!print.ended)
    return (
      <Empty title="Your fingerprint starts with a few books." action={<ButtonLink href="/bookshelf/add?to=finished">Add a book you’ve read</ButtonLink>}>
        Rate the ones you’ve read, or tag what worked and what didn’t, and patterns will show up here.
      </Empty>
    );

  const line = (p: Pattern) => (
    <li key={p.key} className={styles.pattern}>
      <div className={styles.claim}>
        <Strength value={p.strength} />
        <p>{patternSentence(p)}</p>
      </div>
      <div className={styles.under}>
        <Evidence ids={p.bookIds} books={books} />
        <ClaimAnswer claimKey={p.key} claim={patternSentence(p)} />
      </div>
    </li>
  );

  return (
    <>
      <p className={styles.quiet}>
        Measured from {print.ended} finished or put-down reading{print.ended === 1 ? "" : "s"}, {print.rated} with a rating. “Strong” means six or more ratings and a clear difference. Everything else is a hint.
      </p>
      {print.patterns.length ? (
        GROUPS.map(({ kinds, title }) => {
          const here = print.patterns.filter((p) => kinds.includes(p.kind));
          return here.length ? (
            <Section key={title} title={title}>
              <ul className={styles.patterns}>{here.slice(0, 8).map(line)}</ul>
              {here.length > 8 ? (
                <details className={styles.evidence}>
                  <summary>{here.length - 8} more</summary>
                  <ul className={styles.patterns}>{here.slice(8).map(line)}</ul>
                </details>
              ) : null}
            </Section>
          ) : null;
        })
      ) : (
        <p>{print.ready ? "Your ratings are even across everything you read, so nothing stands out yet." : "There aren’t enough ratings for a pattern yet. Around five rated books is where they start to appear."}</p>
      )}

      {print.aspects.length ? (
        <Section title="In your own tags">
          <dl className={styles.aspects}>
            {print.aspects.map((a) => (
              <div key={a.aspect}>
                <dt>{labelOf(ASPECTS, a.aspect)}</dt>
                {a.liked.length ? <dd>You liked: {a.liked.map((t) => `${t.name.toLowerCase()} (${t.bookIds.length})`).join(", ")}</dd> : null}
                {a.disliked.length ? <dd>You didn’t: {a.disliked.map((t) => `${t.name.toLowerCase()} (${t.bookIds.length})`).join(", ")}</dd> : null}
              </div>
            ))}
          </dl>
          <p className={styles.quiet}>The number is how many books you gave each tag.</p>
        </Section>
      ) : null}

      {print.reasons.length ? (
        <Section title="Why you stop reading">
          <p>{print.reasons.map((r) => `${r.name} (${r.count})`).join(", ")}.</p>
        </Section>
      ) : null}

      <Section title="A closer reading, by Claude">
        {configured ? (
          <>
            <p className={styles.wide}>
              Claude can read your ratings, tags and reviews and describe what connects them. It only runs when you press the button. Pressing it sends that reading history to Anthropic, and every observation has to point to your own books.
            </p>
            {last ? (
              <>
                {last.claims.length ? (
                  THEMES.filter((t) => last.claims.some((c) => c.theme === t)).map((theme) => (
                    <div key={theme}>
                      <h3 className={styles.theme}>{THEME_LABELS[theme]}</h3>
                      <ul className={styles.patterns}>
                        {last.claims
                          .filter((c) => c.theme === theme)
                          .map((c) => (
                            <li key={c.key} className={styles.pattern}>
                              <div className={styles.claim}>
                                <Strength value={c.strength} />
                                <p>{c.statement}</p>
                              </div>
                              <ul className={styles.sources}>
                                {c.evidence.map((e) => (
                                  <li key={e.bookId}>
                                    {books.has(e.bookId) ? <Link href={`/bookshelf/books/${e.bookId}`}>{e.title}</Link> : e.title}
                                    {e.quote ? <q>{e.quote}</q> : null}
                                  </li>
                                ))}
                              </ul>
                              <ClaimAnswer claimKey={c.key} claim={c.statement} />
                            </li>
                          ))}
                      </ul>
                    </div>
                  ))
                ) : (
                  <p>Claude didn’t find a pattern your history supports.</p>
                )}
                <p className={styles.quiet}>
                  Written {formatDate(last.createdAt.slice(0, 10))} from {last.used} of {last.total} readings.
                </p>
              </>
            ) : null}
            {digest.used < MIN_READS ? (
              <p>It needs at least {MIN_READS} finished or put-down books with a rating, tags or a review. You have {digest.used}.</p>
            ) : last && last.hash === digest.hash ? (
              <p className={styles.quiet}>Your reading hasn’t changed since then, so there’s nothing new to ask.</p>
            ) : (
              <AskClaude again={Boolean(last)} />
            )}
            <p className={styles.quiet}>
              Used US${spent.toFixed(2)} of this month’s US${synthesisCap().toFixed(2)} limit.
            </p>
          </>
        ) : (
          <div className={styles.wide}>
            <p>This part is optional and isn’t set up. Everything above works without it.</p>
            <p>
              To turn it on, add an <code>ANTHROPIC_API_KEY</code> to Homegirl’s environment variables in Vercel and redeploy. It only ever runs when you ask, usually costs a few cents, and stops at a monthly limit you can change with <code>BOOKSHELF_AI_MONTHLY_CAP_USD</code> (US${synthesisCap().toFixed(2)} now).
            </p>
          </div>
        )}
      </Section>

      {feedback.length ? (
        <Section title="What you’ve corrected">
          <ul className={styles.patterns}>
            {feedback.map((f) => (
              <li key={f.claimKey} className={styles.pattern}>
                <p className={styles.struck}>{f.claim}</p>
                {f.correction ? <p>{f.correction}</p> : null}
                <UndoAnswer claimKey={f.claimKey} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}

export default function FingerprintPage() {
  return (
    <PageContent>
      <BackLink href="/bookshelf/insights">Insights</BackLink>
      <ShelfHeader title="Your reading fingerprint" lede="What makes a book work for you, going by your own ratings and words." />
      <Suspense fallback={<Loading books={2} />}>
        <Fingerprint />
      </Suspense>
    </PageContent>
  );
}
