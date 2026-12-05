"use client";

import { useActionState } from "react";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { TextField } from "@/ui/TextField";
import { updatePassword } from "./actions";
import styles from "../../sign-in/page.module.css";

export function UpdatePasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, {});
  return (
    <form action={action} className={styles.form}>
      <TextField label="New password" name="password" type="password" autoComplete="new-password" minLength={12} required autoFocus />
      <TextField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" minLength={12} required />
      {state.error ? <Notice tone="attention" title={state.error} role="alert" /> : null}
      <Button type="submit" disabled={pending}>
        Save password
      </Button>
    </form>
  );
}
