import { AppTile } from "@/ui/AppTile";
import { LinkList } from "@/ui/LinkList";
import { PageContent } from "@/ui/PageContent";
import { SystemBar } from "@/ui/SystemBar";
import { Clock } from "./_components/Clock";
import { apps, systemDestinations } from "./_components/destinations";
import styles from "./page.module.css";

// Launcher: the time, the two apps, and the shared system pages. Shows no personal
// data, so it prerenders into the static shell; the clock runs in the browser.
export default function LauncherPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <h1 className="visually-hidden">Home</h1>
        <section className={styles.hero} aria-label="Time and date">
          <Clock />
        </section>
        <nav className={styles.apps} aria-label="Apps">
          {apps.map((app) => (
            <AppTile key={app.href} {...app} />
          ))}
        </nav>
        <LinkList label="System" items={systemDestinations} layout="row" />
      </PageContent>
    </>
  );
}
