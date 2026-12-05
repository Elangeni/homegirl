import type { Metadata } from "next";
import { Eyebrow } from "@/ui/Eyebrow";
import { PageContent } from "@/ui/PageContent";
import { SystemBar } from "@/ui/SystemBar";
import { UpdatePasswordForm } from "./UpdatePasswordForm";
import styles from "../../sign-in/page.module.css";

export const metadata: Metadata = { title: "New password" };

export default function UpdatePasswordPage() {
  return (
    <>
      <SystemBar context={"PERSONAL SYSTEM  /  V1"} end={<Eyebrow tone="soft">Private access</Eyebrow>} />
      <PageContent className={styles.page}>
        <section className={styles.credentials} aria-labelledby="password-title">
          <h1 id="password-title" className={styles.title}>
            Choose a new password
          </h1>
          <p className={styles.hint}>At least 12 characters.</p>
          <UpdatePasswordForm />
        </section>
      </PageContent>
    </>
  );
}
