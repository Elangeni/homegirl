import type { Metadata } from "next";
import { Suspense } from "react";
import { requireOwner } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LauncherLink } from "@/ui/LauncherLink";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { EnrichPanel } from "./EnrichPanel";
import { SeedImportForm } from "./SeedImportForm";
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

async function Coverage() {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const [patterns, covers, linked] = await Promise.all([
    supabase.from("patterns").select("id", { count: "exact", head: true }),
    supabase.from("assets").select("pattern_id").eq("role", "cover"),
    supabase.from("patterns").select("id", { count: "exact", head: true }).not("product_url", "is", null),
  ]);
  const withCover = new Set((covers.data ?? []).map((a) => a.pattern_id)).size;
  return (
    <p className={styles.text}>
      {withCover} of {patterns.count ?? 0} patterns have a cover; {linked.count ?? 0} are linked to the designer’s page.
    </p>
  );
}

export default function SourcesPage() {
  return (
    <>
      <SystemBar context={"SYSTEM  /  SOURCES"} end={<LauncherLink />} />
      <PageContent>
        <PageHeader eyebrow="02 / System" title="Sources." />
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
              changed.
            </p>
            <Suspense fallback={<p className={styles.text}>&nbsp;</p>}>
              <Coverage />
            </Suspense>
            <EnrichPanel />
          </section>
          <Notice tag="Not built yet" title="Live intake">
            Your forwarding address, recognized shops, the last nightly run and unreadable receipts will show here once
            live intake is set up (milestone 4).
          </Notice>
        </div>
      </PageContent>
    </>
  );
}
