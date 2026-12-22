"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/ui/Button";
import { Popover } from "@/ui/Popover";
import { TextField } from "@/ui/TextField";
import forms from "../_ui/forms.module.css";
import { FormError } from "../_ui/fields";
import styles from "./insights.module.css";

export function RangeForm(start: { from: string; to: string; on: boolean }) {
  const router = useRouter();
  const [from, setFrom] = useState(start.from);
  const [to, setTo] = useState(start.to);
  const [error, setError] = useState("");
  return (
    <Popover button="Choose dates" buttonClassName={`${styles.rangeButton} ${start.on ? styles.rangeOn : ""}`} align="end">
      {(close) => (
        <form
          className={`${forms.form} ${styles.range}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (!from || !to || from > to) return setError("Choose a first day and a last day after it.");
            setError("");
            close();
            router.push(`/bookshelf/insights?from=${from}&to=${to}`);
          }}
        >
          <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <FormError>{error}</FormError>
          <Button type="submit">Show</Button>
        </form>
      )}
    </Popover>
  );
}
