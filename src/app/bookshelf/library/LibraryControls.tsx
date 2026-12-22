"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SORTS, browseHref, type BrowseState, type Facet, type Sort, type View } from "@/lib/bookshelf/browse";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { rememberView } from "../actions";
import { Select } from "../_ui/fields";
import { Filters } from "../_ui/Filters";
import styles from "./library.module.css";

const BASE = "/bookshelf/library";

export function LibraryControls({ state, facets, matched, total }: { state: BrowseState; facets: Facet[]; matched: number; total: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const show = (change: Partial<BrowseState>) =>
    start(async () => {
      const next = { ...state, ...change };
      if (change.view || change.sort) await rememberView({ view: next.view, sort: next.sort as Exclude<Sort, "tbr"> }).catch(() => {});
      router.replace(browseHref(BASE, state, change), { scroll: false });
    });
  return (
    <div className={styles.controls} aria-busy={pending}>
      <form
        className={styles.search}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          show({ q: String(new FormData(e.currentTarget).get("q") ?? "") });
        }}
      >
        <TextField key={state.q} label="Search your library" name="q" type="search" defaultValue={state.q} placeholder="Title, author, series, tag or ISBN" />
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>
      <div className={styles.sort}>
        <Select label="Sort by" options={SORTS} value={state.sort} onChange={(sort) => show({ sort: sort as Sort })} />
      </div>
      <fieldset className={styles.views}>
        <legend className="visually-hidden">Show as</legend>
        {(["gallery", "table"] as View[]).map((view) => (
          <button key={view} type="button" aria-pressed={state.view === view} onClick={() => show({ view })}>
            {view === "gallery" ? "Covers" : "Table"}
          </button>
        ))}
      </fieldset>
      <div className={styles.filterRow}>
        <Filters base={BASE} state={state} facets={facets} matched={matched} />
        <span className={styles.count} role="status">
          {matched === total ? `${total} book${total === 1 ? "" : "s"}` : `${matched} of ${total}`}
        </span>
      </div>
    </div>
  );
}
