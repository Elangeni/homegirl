import type { Metadata } from "next";
import { Suspense } from "react";
import { requireOwner } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LauncherLink } from "@/ui/LauncherLink";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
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
          <Notice tag="Not built yet" title="Live intake">
            Your forwarding address, recognized shops, the last nightly run and unreadable receipts will show here once
            live intake is set up (milestone 4).
          </Notice>
        </div>
      </PageContent>
    </>
  );
}
