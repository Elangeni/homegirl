"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { browseHref, toggleFilter, valueLabel, type BrowseState, type Facet, type FacetKey } from "@/lib/bookshelf/browse";
import { Button } from "@/ui/Button";
import styles from "./Filters.module.css";
import { Sheet } from "@/ui/Sheet";

const FEW = 14;

/** The filter button, its sheet of choices, and what's chosen as removable chips. */
export function Filters({ base, state, facets, matched }: { base: string; state: BrowseState; facets: Facet[]; matched: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const chosen = facets.flatMap((f) => (state.filters[f.key] ?? []).map((value) => ({ key: f.key, value })));
  const go = (filters: BrowseState["filters"]) => start(() => router.replace(browseHref(base ?? pathname, state, { filters }), { scroll: false }));
  const toggle = (key: FacetKey, value: string) => go(toggleFilter(state.filters, key, value));

  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>
        Filters{chosen.length ? ` (${chosen.length})` : ""}
      </Button>
      {chosen.length ? (
        <ul className={styles.chosen} aria-label="Filters in use">
          {chosen.map(({ key, value }) => (
            <li key={`${key}:${value}`}>
              <button type="button" className={styles.on} onClick={() => toggle(key, value)}>
                <span className="visually-hidden">Remove filter: </span>
                {valueLabel(key, value)} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
          {chosen.length > 1 ? (
            <li>
              <button type="button" className={styles.clear} onClick={() => go({})}>
                Clear all
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {open ? (
        <Sheet title="Filter books" onClose={() => setOpen(false)}>
          <div className={styles.facets} aria-busy={pending}>
            {facets
              .filter((f) => f.options.length)
              .map((f) => (
                <FacetGroup key={f.key} facet={f} on={state.filters[f.key] ?? []} toggle={(v) => toggle(f.key, v)} />
              ))}
          </div>
          <div className={styles.foot}>
            <Button onClick={() => setOpen(false)}>{matched === 1 ? "Show 1 book" : `Show ${matched} books`}</Button>
            {chosen.length ? (
              <Button variant="quiet" onClick={() => go({})}>
                Clear all
              </Button>
            ) : null}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

function FacetGroup({ facet, on, toggle }: { facet: Facet; on: string[]; toggle: (value: string) => void }) {
  const [all, setAll] = useState(false);
  const many = facet.options.length > FEW;
  // The few shown are the most common, plus anything already chosen, in their usual order.
  const common = new Set([...facet.options].sort((a, b) => b.count - a.count).slice(0, FEW).map((o) => o.value));
  const options = many && !all ? facet.options.filter((o) => common.has(o.value) || on.includes(o.value)) : facet.options;
  return (
    <fieldset className={styles.facet}>
      <legend>{facet.label}</legend>
      <div className={styles.options}>
        {options.map((o) => (
          <button key={o.value} type="button" className={on.includes(o.value) ? styles.on : styles.option} aria-pressed={on.includes(o.value)} onClick={() => toggle(o.value)}>
            {o.label} <span className={styles.count}>{o.count}</span>
          </button>
        ))}
        {many ? (
          <button type="button" className={styles.clear} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${facet.options.length}`}
          </button>
        ) : null}
      </div>
    </fieldset>
  );
}
