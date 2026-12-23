import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  activeFilters,
  browse,
  browseHref,
  clearFiltersHref,
  parseBrowse,
  type BrowseEntry,
  type BrowsePrefs,
  type BrowseState,
  type FacetKey,
  LIBRARY_PREFS_KEY,
} from "@/lib/library/browse";
import { listLibrary } from "@/lib/library/patterns";
import { getPreference } from "@/lib/preferences";
import { Button, ButtonLink } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { PageContent } from "@/ui/PageContent";
import { PatternImage } from "@/ui/PatternImage";
import { Rating } from "@/ui/StarRow";
import { SystemBar } from "@/ui/SystemBar";
import { FavoriteButton } from "./FavoriteButton";
import { FilterSelect } from "./FilterSelect";
import { patternImages } from "./images";
import { PrefSaver } from "./PrefSaver";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Pattern Library" };

const FORMAT_LABEL: Record<string, string> = { pdf: "PDF", paper: "Paper" };
const CRAFT_TABS = [
  { value: null, label: "All" },
  { value: "sewing", label: "Sewing" },
  { value: "knitting", label: "Knitting" },
  { value: "crochet", label: "Crochet" },
] as const;
const SORTS = [
  { value: "name", label: "Name" },
  { value: "designer", label: "Designer" },
  { value: "acquired", label: "Newest purchase" },
  { value: "added", label: "Recently added" },
  { value: "rating", label: "Highest rated" },
  { value: "unrated", label: "Unrated first" },
  { value: "again", label: "Would make again" },
] as const;

function meta(e: BrowseEntry) {
  return [
    e.patternNumber && e.patternNumber !== e.name ? e.patternNumber : null,
    e.category,
    e.audience === "kids" ? "Kids" : null,
    e.sizeRange,
    e.formats.map((f) => FORMAT_LABEL[f] ?? f).join(" + "),
    e.craft !== "sewing" ? e.craft[0].toUpperCase() + e.craft.slice(1) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function hrefMap(state: BrowseState, key: Exclude<FacetKey, "craft">, values: string[]) {
  return Object.fromEntries([["", browseHref(state, { [key]: null })], ...values.map((v) => [v, browseHref(state, { [key]: v })])]);
}

function Results({ entries, state }: { entries: BrowseEntry[]; state: BrowseState }) {
  if (state.view === "list") {
    return (
      <ul className={styles.list} aria-label="Patterns">
        {entries.map((e) => {
          const img = patternImages(e, state.image);
          return (
            <li key={e.id} className={styles.row}>
              <Link href={`/patterns/${e.id}`} className={styles.rowLink}>
                <PatternImage images={img.verified} fallbacks={img.fallbacks} />
                <span className={styles.rowText}>
                  <span className={styles.name}>{e.name}</span>
                  <span className={styles.designer}>{e.designer}</span>
                  <span className={styles.meta}>{meta(e)}</span>
                  <Rating value={e.rating} />
                </span>
              </Link>
              <FavoriteButton patternId={e.id} favorite={e.favorite} name={e.name} />
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <ul className={styles.grid} aria-label="Patterns">
      {entries.map((e) => {
        const img = patternImages(e, state.image);
        return (
          <li key={e.id} className={styles.card}>
            <Link href={`/patterns/${e.id}`} className={styles.cardLink}>
              <PatternImage images={img.verified} fallbacks={img.fallbacks} size="card" labelFallback />
              <span className={styles.name}>{e.name}</span>
              <span className={styles.designer}>{e.designer}</span>
              <Rating value={e.rating} />
            </Link>
            <FavoriteButton patternId={e.id} favorite={e.favorite} name={e.name} />
          </li>
        );
      })}
    </ul>
  );
}

async function Library({ searchParams }: { searchParams: PageProps<"/patterns">["searchParams"] }) {
  // Reading the request first keeps everything below at request time.
  const params = await searchParams;
  const [saved, all] = await Promise.all([getPreference<BrowsePrefs>(LIBRARY_PREFS_KEY), listLibrary()]);
  const state = parseBrowse(params, saved ?? {});

  if (!all.length) {
    return (
      <>
        <Notice title="No patterns yet">Add the first one whenever you buy a pattern you love.</Notice>
        <ButtonLink href="/patterns/new" className={styles.add}>
          Add pattern
        </ButtonLink>
      </>
    );
  }
  const result = browse(all, state);
  const active = activeFilters(state);
  const filtersOpen = Boolean(state.category || state.designer || state.format || state.audience || state.rating || state.again);
  const showCraft = true; // Always: knitting and crochet are first-class even before any are imported.

  return (
    <>
      <PrefSaver current={{ view: state.view, image: state.image, sort: state.sort }} saved={saved ?? {}} />
      <div className={styles.toolbar}>
        <div className={styles.topRow}>
          <form className={styles.search} role="search" action="/patterns">
            <label htmlFor="library-search" className="visually-hidden">
              Search patterns
            </label>
            <input
              id="library-search"
              className={styles.searchInput}
              name="q"
              type="search"
              defaultValue={state.q}
              placeholder="Search name, designer, number or category"
            />
            {/* Keep the other filters when searching. */}
            {(["craft", "category", "designer", "format", "audience", "rating", "again", "missing"] as const).map((k) =>
              state[k] ? <input key={k} type="hidden" name={k} value={state[k]!} /> : null,
            )}
            {state.favorites ? <input type="hidden" name="favorites" value="1" /> : null}
            <Button type="submit" variant="quiet">
              Search
            </Button>
          </form>
          <ButtonLink href="/patterns/new" className={styles.add}>
            Add pattern
          </ButtonLink>
        </div>

        {showCraft ? (
          <nav className={styles.tabs} aria-label="Craft">
            {CRAFT_TABS.map((t) => (
              <Link
                key={t.label}
                href={browseHref(state, { craft: t.value, category: null })}
                className={styles.tab}
                aria-current={state.craft === t.value ? "page" : undefined}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        ) : null}

        <details className={styles.filters} open={filtersOpen || undefined}>
          <summary className={styles.filtersSummary}>
            Filters{active.length ? ` (${active.length})` : ""}
          </summary>
          <div className={styles.filterGrid}>
            <FilterSelect
              label="Category"
              value={state.category}
              allLabel="All categories"
              options={result.facets.category}
              hrefs={hrefMap(state, "category", result.facets.category.map((f) => f.value))}
            />
            <FilterSelect
              label="Designer"
              value={state.designer}
              allLabel="All designers"
              options={result.facets.designer}
              hrefs={hrefMap(state, "designer", result.facets.designer.map((f) => f.value))}
            />
            <FilterSelect
              label="Format"
              value={state.format}
              allLabel="Any format"
              options={result.facets.format}
              hrefs={hrefMap(state, "format", result.facets.format.map((f) => f.value))}
            />
            <FilterSelect
              label="Audience"
              value={state.audience}
              allLabel="Anyone"
              options={result.facets.audience}
              hrefs={hrefMap(state, "audience", result.facets.audience.map((f) => f.value))}
            />
            <FilterSelect
              label="My rating"
              value={state.rating}
              allLabel="Any rating"
              options={result.facets.rating}
              hrefs={hrefMap(state, "rating", result.facets.rating.map((f) => f.value))}
            />
            <FilterSelect
              label="Make again?"
              value={state.again}
              allLabel="Any answer"
              options={result.facets.again}
              hrefs={hrefMap(state, "again", result.facets.again.map((f) => f.value))}
            />
          </div>
        </details>

        <div className={styles.viewBar}>
          <Link
            href={browseHref(state, { favorites: !state.favorites })}
            className={styles.toggle}
            aria-pressed={state.favorites}
          >
            ★ Favorites{result.favorites ? ` (${result.favorites})` : ""}
          </Link>
          <FilterSelect
            quiet
            label="Sort"
            value={state.sort}
            options={[...SORTS]}
            hrefs={Object.fromEntries(SORTS.map((s) => [s.value, browseHref(state, { sort: s.value })]))}
          />
          <div className={styles.segment} role="group" aria-label="Layout">
            <Link href={browseHref(state, { view: "grid" })} className={styles.toggle} aria-pressed={state.view === "grid"}>
              Grid
            </Link>
            <Link href={browseHref(state, { view: "list" })} className={styles.toggle} aria-pressed={state.view === "list"}>
              List
            </Link>
          </div>
          <div className={styles.segment} role="group" aria-label="Images">
            <Link href={browseHref(state, { image: "cover" })} className={styles.toggle} aria-pressed={state.image === "cover"}>
              Covers
            </Link>
            <Link href={browseHref(state, { image: "drawing" })} className={styles.toggle} aria-pressed={state.image === "drawing"}>
              Drawings
            </Link>
          </div>
        </div>
      </div>

      <div className={styles.status} aria-live="polite">
        <p className={styles.count}>
          {result.shown.length === result.total ? `${result.total} patterns` : `${result.shown.length} of ${result.total} patterns`}
        </p>
        {active.length ? (
          <ul className={styles.chips} aria-label="Active filters">
            {active.map((f) => (
              <li key={f.key}>
                <Link href={f.href} className={styles.chip} aria-label={`Remove filter: ${f.label}`}>
                  {f.label} <span aria-hidden="true">×</span>
                </Link>
              </li>
            ))}
            <li>
              <Link href={clearFiltersHref(state)} className={styles.clear}>
                Clear all
              </Link>
            </li>
          </ul>
        ) : null}
      </div>
      {state.image === "drawing" ? (
        <p className={styles.count}>
          Showing line drawings. Patterns without one show a generic illustration of their category, marked “Illustration”.
        </p>
      ) : null}

      {result.shown.length ? (
        <Results entries={result.shown} state={state} />
      ) : (
        <Notice title="No patterns match">
          Try fewer filters, or <Link href={clearFiltersHref(state)}>clear them all</Link>.
        </Notice>
      )}

      <p className={styles.housekeeping}>
        <Link href={browseHref(state, { missing: "image" })}>{result.missingImage} without an image</Link>
        {" · "}
        <Link href={browseHref(state, { missing: "details" })}>{result.incomplete} missing a category or size range</Link>
      </p>
    </>
  );
}

export default function PatternLibraryPage(props: PageProps<"/patterns">) {
  return (
    <>
      <SystemBar />
      <PageContent className={styles.page}>
        <h1 className="visually-hidden">Pattern Library</h1>
        <Suspense fallback={<p className={styles.count}>Loading…</p>}>
          <Library searchParams={props.searchParams} />
        </Suspense>
      </PageContent>
    </>
  );
}
