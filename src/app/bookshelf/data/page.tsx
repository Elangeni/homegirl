import type { Metadata } from "next";
import { Suspense } from "react";
import { readShelf, shelfClient } from "@/lib/bookshelf/server";
import { accountFromEnv } from "@/lib/bookshelf/sheet/google";
import { loadSheetSync } from "@/lib/bookshelf/sheet/sync";
import { PageContent } from "@/ui/PageContent";
import { Loading, Section, ShelfHeader } from "../_ui/Page";
import styles from "./data.module.css";
import { FillDetails } from "./FillDetails";
import { ImportWizard } from "./ImportWizard";
import { SheetSync } from "./SheetSync";

export const metadata: Metadata = { title: "Import & export" };
// Syncing works through a sheet a piece at a time; each piece is well under this.
export const maxDuration = 120;

const EXPORTS = [
  { what: "log", name: "Reading log", about: "One spreadsheet row for every time you read a book. Opens in Google Sheets." },
  { what: "json", name: "Complete backup", about: "Everything on your shelf in one JSON file, with the links between records kept." },
  { what: "csv", name: "Every table", about: "A zip with one CSV for each kind of record." },
  { what: "covers", name: "Cover images", about: "A zip of the covers stored here." },
];

async function Sheet() {
  const { supabase } = await shelfClient();
  return <SheetSync shareWith={accountFromEnv()?.email ?? null} current={await loadSheetSync(supabase)} />;
}

async function Missing() {
  const books = await readShelf();
  const thin = books.filter((b) => !b.cover || !b.pageCount || !b.genres.length || !b.published).map((b) => ({ id: b.id, title: b.title }));
  return <FillDetails books={thin} coverless={books.filter((b) => !b.cover).map((b) => ({ id: b.id, title: b.title }))} />;
}

export default function DataPage() {
  return (
    <PageContent>
      <ShelfHeader title="Import & export" lede="Bring your reading history in, and take it with you whenever you like." />
      <Section title="Your Google Sheet" id="sheet">
        <Suspense fallback={<Loading books={1} />}>
          <Sheet />
        </Suspense>
      </Section>
      <Section title="Bring in a spreadsheet once">
        <ImportWizard />
      </Section>
      <Section title="Fill in missing details" id="details">
        <Suspense fallback={<Loading books={1} />}>
          <Missing />
        </Suspense>
      </Section>
      <Section title="Take a copy">
        <ul className={styles.exports}>
          {EXPORTS.map((e) => (
            <li key={e.what}>
              <a href={`/bookshelf/export?what=${e.what}`} download>
                {e.name}
              </a>
              <span>{e.about}</span>
            </li>
          ))}
        </ul>
      </Section>
    </PageContent>
  );
}
