import type { Metadata } from "next";
import { Eyebrow } from "@/ui/Eyebrow";
import { Masthead } from "@/ui/Masthead";
import { PageContent } from "@/ui/PageContent";
import { SystemBar } from "@/ui/SystemBar";
import { SignInForm } from "./SignInForm";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <>
      <SystemBar context={"PERSONAL SYSTEM  /  V1"} end={<Eyebrow tone="soft">Private access</Eyebrow>} />
      <PageContent className={styles.page}>
        <div className={styles.layout}>
          <Masthead
            compact
            className={styles.masthead}
            edition="HOMEGIRL / PRIVATE SPACE"
            headline={
              <>
                A place for
                <br />
                your things.
              </>
            }
            lede="Your personal pattern collection, kept in order."
          />
          <section className={styles.credentials} aria-labelledby="sign-in-title">
            <h2 id="sign-in-title" className={styles.title}>
              Sign in
            </h2>
            <p className={styles.hint}>Use the email for your Homegirl account.</p>
            <SignInForm />
          </section>
        </div>
      </PageContent>
    </>
  );
}
