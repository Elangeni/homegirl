import Link from "next/link";
import styles from "./SystemBar.module.css";

export type AppKey = "patterns" | "projects";

const APPS: { key: AppKey; href: string; name: string; short: string }[] = [
  { key: "patterns", href: "/patterns", name: "Pattern Library", short: "Patterns" },
  { key: "projects", href: "/projects", name: "Project Studio", short: "Projects" },
];

type SystemBarProps = {
  /** The app this page belongs to, marked as current in the app links. */
  current?: AppKey;
  /** Signed-out pages show only the wordmark. */
  signedOut?: boolean;
};

/** The Homegirl header: wordmark home, the apps, and a quiet settings link. */
export function SystemBar({ current, signedOut = false }: SystemBarProps) {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link href="/" className={styles.wordmark} aria-label="homegirl. home">
          <span className={styles.tab} aria-hidden="true" />
          <span className={styles.brand}>homegirl.</span>
        </Link>
        {signedOut ? null : (
          <nav className={styles.nav} aria-label="Apps">
            {APPS.map((app) => (
              <Link
                key={app.key}
                href={app.href}
                className={styles.app}
                aria-current={current === app.key ? "page" : undefined}
              >
                <span className={styles.long}>{app.name}</span>
                <span className={styles.short} aria-hidden="true">
                  {app.short}
                </span>
              </Link>
            ))}
            <Link href="/settings" className={styles.settings} aria-label="Settings and account">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/account.svg" width={20} height={20} alt="" />
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}
