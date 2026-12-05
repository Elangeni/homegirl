import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listLibrary, searchLibrary, type LibraryEntry } from "@/lib/library/patterns";
import { Button } from "@/ui/Button";
import { Cover } from "@/ui/Cover";
import { LauncherLink } from "@/ui/LauncherLink";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { RecordList } from "@/ui/RecordList";
import { SystemBar } from "@/ui/SystemBar";
import { TextField } from "@/ui/TextField";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Pattern Library" };

const FORMAT_LABEL: Record<string, string> = { pdf: "PDF", paper: "Paper" };

function meta(e: LibraryEntry) {
  return [
    e.designer,
    e.patternNumber && e.patternNumber !== e.name ? e.patternNumber : null,
    e.category,
    e.audience === "kids" ? "Kids" : null,
    e.sizeRange,
    e.formats.map((f) => FORMAT_LABEL[f] ?? f).join(" + "),
    ...e.memberships,
  ]
    .filter(Boolean)
    .join(" · ");
}

async function Library({ searchParams }: { searchParams: PageProps<"/patterns">["searchParams"] }) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  const all = await listLibrary();
  const shown = searchLibrary(all, query);

  if (!all.length) {
    return (
      <Notice title="No patterns yet">Import the seed catalog from Sources to fill the library.</Notice>
    );
  }
  return (
    <>
      <form className={styles.search} role="search" action="/patterns">
        <TextField label="Search" name="q" type="search" defaultValue={query} placeholder="Name, designer, number, category or size" />
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>
      <p className={styles.count} aria-live="polite">
        {query ? `${shown.length} of ${all.length} patterns` : `${all.length} patterns`}
      </p>
      <RecordList label="Patterns" items={shown.map((e) => ({
          key: e.id,
          title: (
            <Link href={`/patterns/${e.id}`} className={styles.rowLink}>
              {e.name}
            </Link>
          ),
          meta: meta(e),
          media: <Cover src={e.coverId ? `/images/${e.coverId}` : null} name={e.name} />,
        }))} />
    </>
  );
}

export default function PatternLibraryPage(props: PageProps<"/patterns">) {
  return (
    <>
      <SystemBar context={"PATTERN LIBRARY  /  INDEX 02"} end={<LauncherLink />} />
      <PageContent>
        <PageHeader eyebrow="Pattern Library" title="Your patterns." />
        <div className={styles.body}>
          <Suspense fallback={<p className={styles.count}>Loading…</p>}>
            <Library searchParams={props.searchParams} />
          </Suspense>
        </div>
      </PageContent>
    </>
  );
}
