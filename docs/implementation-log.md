# Implementation log

A running record of what landed, the decisions behind it, and what's blocked. Newest first.

## December 2026 overnight sprint (branch `overnight-sprint`)

### What landed

| Area | What it does | How it was checked |
| --- | --- | --- |
| Garment fallbacks | Nine SVGs in `public/garments/`, a category → art map (`src/lib/library/garment-art.ts`), and `PatternImage`. Order: verified cover, then verified line drawing, then category art, then generic art. A failed image load moves to the next candidate. Fallbacks have a fixed 3:4 box and an "Illustration" tag, and are never stored in the database. | Unit tests for the category map; failed loads checked in the browser. |
| Missing images | Root cause: enrichment had never run in production (0 attempts, 0 assets). Enrichment now records each run in `enrichment_runs` (counts, image failures, blocked sites). Sources shows the last successful run, patterns with images, patterns awaiting lookup and failures. Added a daily Vercel Cron route and a resumable backfill script. | Local sample against the live designer sites (results below). |
| Library browsing | Search (name, designer, number, category); craft tabs that are always visible (All, Sewing, Knitting, Crochet); category, designer, format and audience filters; favorites; sort by name, designer, purchase date or date added; grid or list; covers or drawings. Active filters show as removable chips, with Clear all. A housekeeping line links to patterns missing images or details. View, sort and image mode persist per account in `preferences`. | Unit tests for filter logic; checked in the browser, including persistence after a reload. |
| Shell | The header is just the wordmark, which always returns to the home screen. The home screen is the clock hero plus a left-aligned grid of app icons (Pattern Library, Project Studio, Settings). Icons are from `public/icons/apps/`, each with its name underneath as one link. There are no cards and no footer. Settings gathers Sources, Review imports, Data export and the account (change password, sign out); those pages keep their routes and link back to Settings. The clock uses the local time zone, 12-hour time with no seconds, and resyncs on wake, focus and midnight. | Clock unit tests (midnight, time zones); checked in the browser at 1280×800, 1024×600, 800×480 (no scrolling) and 375 px (three icons across). |
| Palette | Vanilla, Seafoam, Coral, Blush and Charcoal, through semantic tokens. The old blue, yellow and black are removed. | Contrast below. |
| Project Studio | Projects (name, craft, status, optional pattern, photo and notes), grouped by status. Create, edit, complete, reopen, archive and unarchive. Shopping goals are modeled separately: a fixed set of slots, and a slot earns one credit when any of its alternatives is completed. Goal setup runs in one transaction and is keyed by name. Goals can be closed without losing history. | 7 model tests and 13 database tests against a local Supabase (see below); the goal was set up and statuses changed in the browser. |
| Data export | JSON (every table), CSV (zip, one file per table) and images (streamed zip of covers, drawings and project photos). Reads go through the owner's session, so row-level security applies. A test fails if a table is missing from the export list. | Unit tests (the zip round-trips through `unzip`; CSV escaping and formula neutralizing). Locally: JSON 1.1 MB, CSV zip 0.56 MB, images zip 11.5 MB with 31 entries; signed out redirects to sign-in. |
| Pi and mobile | Launcher fits without scrolling at 1280×800, 1024×600 and 800×480. Clock is sized by both height and width. No horizontal overflow on the launcher, library or Studio at 375 px. Touch targets are at least 44 px, apart from inline text links. | Browser checks at each size; screenshots are kept locally in `private/screenshots/` (gitignored, because they show project names). |

### Enrichment results (actual)

- **Production: none yet.** Enrichment has never run there. Running it from here needs the Supabase secret key, which wasn't available to this session (see Blockers).
- **Local sample** (local database seeded from the 194-row catalog: 184 patterns, 51 designers), run from a laptop against the designers' live sites with `--per-designer` sampling:
  - 30 patterns looked up across 10 designers.
  - 25 matched, giving 25 covers and 6 line drawings.
  - 3 not found and 2 sent to review as suggestions.
  - 0 image failures.

  Designers: Closet Core, Friday, Helen's Closet, Made for Mermaids, Simplicity, McCall's, Butterick, Vogue, New Look, Know Me.
- **Not yet known:** whether designer sites block Vercel's IP ranges. The Sources panel now lists blocked sites per run, so the first nightly run will show it.

### Contrast (WCAG 2.x)

| Text color | Vanilla | Seafoam | Blush | Coral | Inset |
| --- | --- | --- | --- | --- | --- |
| Charcoal (ink) | 14.4 | 10.6 | 9.6 | 8.0 | 12.9 |
| Muted `#5a544d` | 7.1 | 5.2 | 4.7 | 3.95 | 6.4 |

Every pairing used meets AA. Muted text is never placed on coral, which is used only for the primary button (charcoal text) and the wordmark square. The focus ring is charcoal: 10.6:1 or better on every background.

### Decisions

- **Family names stay out of the repository.** The repo is public, so the 15-slot backlog lives in `private/shopping-goal-backlog.txt` (gitignored) and is pasted into **Project Studio → Set up a shopping goal**. The crafts I guessed:
  - socks: knitting;
  - Harry Potter CAL: crochet;
  - quilt top: quilting;
  - quilted shoes: sewing;
  - tote and belt: leatherwork.
  
  Change them on each project if they're wrong.
- **Goal credit is per slot, computed, never stored.** Completing both alternatives gives one credit. Reopening removes it. Archiving keeps it. Projects added later never join a goal.
- **Archive, not delete.** A project linked to a goal can't be deleted (`on delete restrict`), so goal history can't silently change.
- **Browsing state.** Filters live in the URL so links and the back button work. View, sort and image mode live in the database, so they follow you between devices.
- **No new dependencies or paid services.** The zip writer is about 120 lines. The nightly job uses Vercel Hobby cron (once a day).
- **The garment SVGs are copied as supplied.**

### Blockers and manual steps

1. **Supabase secret key and cron secret** in Vercel (Production): `SUPABASE_SECRET_KEY` and `CRON_SECRET`. Until they're set, the nightly enrichment job refuses to run. See `docs/setup.md` §3.
2. **Apply the three new migrations** with `supabase db push`: enrichment runs, preferences and Project Studio. They are additive and change no existing rows.
3. **First backfill:** press **Look up details** on Sources a few times, or run `scripts/enrich-backfill.ts` from your laptop (`docs/setup.md` §5).
4. **Set up the shopping goal** by pasting `private/shopping-goal-backlog.txt` into /projects/goals/new. Expected result: 1 of 9, with 8 to go.

### Known gaps

- The image export hasn't been tried on Vercel with the full library (see `docs/todo.md`).
- `goal_slot_projects` row-level security checks the row's owner but not the linked project's owner. With a single account this can't matter; it would need a check if Homegirl ever had a second user.
- No page lists closed goals yet; they are included in the export.
