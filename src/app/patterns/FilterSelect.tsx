"use client";

import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import styles from "./page.module.css";

type Option = { value: string; label: string; count?: number };

/** A filter or sort choice that applies as soon as it changes (each option carries its own link). */
export function FilterSelect({
  label,
  value,
  options,
  hrefs,
  allLabel,
  quiet = false,
}: {
  label: string;
  value: string | null;
  options: Option[];
  /** Link for each option value, and "" for "all". */
  hrefs: Record<string, string>;
  allLabel?: string;
  /** Not a filter (sort), so never shown as active. */
  quiet?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const id = useId();
  return (
    <div className={`${styles.select} ${value && !quiet ? styles.selectActive : ""}`} data-pending={pending || undefined}>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(e) => {
          const href = hrefs[e.target.value];
          if (href) start(() => router.push(href, { scroll: false }));
        }}
      >
        {allLabel ? <option value="">{allLabel}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.count == null ? o.label : `${o.label} (${o.count})`}
          </option>
        ))}
      </select>
    </div>
  );
}
