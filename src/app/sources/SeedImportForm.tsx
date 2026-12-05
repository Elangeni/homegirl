"use client";

import { useActionState } from "react";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { TextField } from "@/ui/TextField";
import { importSeedCatalog, type ImportState } from "./actions";
import styles from "./page.module.css";

const idle: ImportState = { status: "idle" };

function plural(n: number, word: string, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`;
}

export function SeedImportForm() {
  const [state, action, pending] = useActionState(importSeedCatalog, idle);

  return (
    <form action={action} className={styles.form}>
      <TextField label="Seed catalog (CSV)" name="file" type="file" accept=".csv,text/csv" required />
      <Button type="submit" disabled={pending}>
        {pending ? "Importing…" : "Import"}
      </Button>
      {state.status === "done" ? (
        <Notice title={`Imported ${plural(state.summary.rows, "row")}.`}>
          {plural(state.summary.newPatterns, "new pattern")}, {plural(state.summary.updatedPatterns, "updated pattern")},{" "}
          {plural(state.summary.newDesigners, "new designer")}, {plural(state.summary.newAcquisitions, "new acquisition")},{" "}
          {plural(state.summary.newCopies, "new copy", "new copies")} and{" "}
          {plural(state.summary.newReviewItems, "new review item")}.
        </Notice>
      ) : null}
      {state.status === "error" ? (
        <Notice tone="attention" title={state.message} role="alert">
          {state.problems?.join(" ")}
        </Notice>
      ) : null}
    </form>
  );
}
