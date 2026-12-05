"use client";

import { useActionState } from "react";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { TextField } from "@/ui/TextField";
import { requestPasswordReset, signIn, type FormState } from "./actions";
import styles from "./page.module.css";

const idle: FormState = { status: "idle" };

function withNext(dispatch: (formData: FormData) => void) {
  return (formData: FormData) => {
    formData.set("next", new URLSearchParams(window.location.search).get("next") ?? "/");
    dispatch(formData);
  };
}

export function SignInForm() {
  const [signInState, signInAction, signingIn] = useActionState(signIn, idle);
  const [resetState, resetAction, resetting] = useActionState(requestPasswordReset, idle);
  const pending = signingIn || resetting;

  return (
    <form action={withNext(signInAction)} className={styles.form}>
      <TextField
        label="Email address"
        name="email"
        type="email"
        autoComplete="username"
        placeholder="you@example.com"
        required
        autoFocus
      />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        placeholder="Enter your password"
        required
      />
      {signInState.status === "error" ? (
        <Notice tone="attention" title={signInState.message ?? "Couldn’t sign in."} role="alert" />
      ) : null}
      {resetState.status !== "idle" ? (
        <Notice
          tone={resetState.status === "sent" ? "info" : "attention"}
          title={resetState.message ?? ""}
          role={resetState.status === "sent" ? "status" : "alert"}
        />
      ) : null}
      <Button type="submit" disabled={pending}>
        Sign in
      </Button>
      <Button type="submit" variant="quiet" formAction={resetAction} formNoValidate disabled={pending}>
        Reset password
      </Button>
    </form>
  );
}
