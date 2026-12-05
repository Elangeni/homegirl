import { AppGrid } from "@/ui/AppIcon";
import { PageContent } from "@/ui/PageContent";
import { SystemBar } from "@/ui/SystemBar";
import { Clock } from "./_components/Clock";
import { apps } from "./_components/destinations";
import styles from "./page.module.css";

// Home screen: the time and the apps. Shows no personal data, so it prerenders into
// the static shell; the clock runs in the browser.
export default function HomePage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <h1 className="visually-hidden">Home</h1>
        <section className={styles.hero} aria-label="Time and date">
          <Clock />
        </section>
        <AppGrid apps={apps} />
      </PageContent>
    </>
  );
}
