import { AppTile } from "@/ui/AppTile";
import { Eyebrow } from "@/ui/Eyebrow";
import { LauncherLink } from "@/ui/LauncherLink";
import { LinkList } from "@/ui/LinkList";
import { Masthead } from "@/ui/Masthead";
import { PageContent } from "@/ui/PageContent";
import { SystemBar } from "@/ui/SystemBar";
import { apps, systemDestinations } from "./_components/destinations";
import styles from "./page.module.css";

// App launcher (Figma 01). Protected by the proxy; shows no personal data,
// so it prerenders into the static shell.
export default function LauncherPage() {
  return (
    <>
      <SystemBar context={"PERSONAL SYSTEM  /  INDEX 01"} end={<LauncherLink />} />
      <PageContent>
        <Masthead
          edition="HOMEGIRL / V1"
          editionEnd="PERSONAL SYSTEM"
          headline="A place for your things."
          lede="A personal space that stays organized in the background."
        />
        <div className={styles.index}>
          <section className={styles.applications} aria-labelledby="apps-heading">
            <Eyebrow as="h2" tone="action">
              <span id="apps-heading">01 / Applications</span>
            </Eyebrow>
            {apps.map((app) => (
              <AppTile key={app.href} {...app} />
            ))}
          </section>
          <nav className={styles.system} aria-labelledby="system-heading">
            <Eyebrow as="h2" tone="action">
              <span id="system-heading">02 / System</span>
            </Eyebrow>
            <LinkList label="System" items={systemDestinations} />
          </nav>
        </div>
      </PageContent>
    </>
  );
}
