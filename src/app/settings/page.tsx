import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireOwner } from "@/lib/auth";
import { Button } from "@/ui/Button";
import { Eyebrow } from "@/ui/Eyebrow";
import { LinkList } from "@/ui/LinkList";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { signOut } from "../actions";
import { settingsDestinations, shopSettings } from "../_components/destinations";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Settings" };

async function SignedInAs() {
  const owner = await requireOwner();
  return <p className={styles.account}>Signed in as {owner.email ?? "the owner"}</p>;
}

// Settings: the system utilities shared by every app, and the account.
export default function SettingsPage() {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <PageHeader eyebrow="System" title="Settings." />
        <section className={styles.section} aria-labelledby="settings-data">
          <Eyebrow as="h2" tone="muted" id="settings-data">
            Your data
          </Eyebrow>
          <LinkList label="Your data" items={settingsDestinations} />
        </section>
        <section className={styles.section} aria-labelledby="settings-shop">
          <Eyebrow as="h2" tone="muted" id="settings-shop">
            Project Studio
          </Eyebrow>
          <LinkList label="Project Studio" items={shopSettings} />
        </section>
        <section className={styles.section} aria-labelledby="settings-account">
          <Eyebrow as="h2" tone="muted" id="settings-account">
            Account
          </Eyebrow>
          <Suspense fallback={<p className={styles.account}>&nbsp;</p>}>
            <SignedInAs />
          </Suspense>
          <div className={styles.actions}>
            <Link href="/auth/update-password" className={styles.link}>
              Change password
            </Link>
            <form action={signOut}>
              <Button type="submit" variant="quiet">
                Sign out
              </Button>
            </form>
          </div>
        </section>
      </PageContent>
    </>
  );
}
