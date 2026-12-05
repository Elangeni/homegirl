import type { Metadata } from "next";
import { Suspense } from "react";
import { requireOwner } from "@/lib/auth";
import { Button } from "@/ui/Button";
import { signOut } from "../actions";
import { Placeholder } from "../_components/Placeholder";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Settings & account" };

async function SignedInAs() {
  const owner = await requireOwner();
  return <p className={styles.account}>Signed in as {owner.email ?? "the owner"}</p>;
}

export default function SettingsPage() {
  return (
    <Placeholder
      context={"SYSTEM  /  SETTINGS"}
      eyebrow="02 / System"
      title="Settings & account."
      arrives="Connected services and preferences arrive alongside live intake (milestone 4)."
    >
      <Suspense fallback={<p className={styles.account}>&nbsp;</p>}>
        <SignedInAs />
      </Suspense>
      <form action={signOut}>
        <Button type="submit" variant="quiet">
          Sign out
        </Button>
      </form>
    </Placeholder>
  );
}
