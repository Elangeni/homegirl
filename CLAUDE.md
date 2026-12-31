# Homegirl — agent guide

The source of truth is the living spec: **Homegirl V1 Spec: Shell and Pattern Library**
(https://claude.ai/artifact/WFuRrDAyUhMca87pqL2Rwf). Read it before building. If this file and the spec disagree, the spec wins, except where this file says the owner has since changed something (marked "owner, December 2026").

## What Homegirl is

A personal operating system that keeps an organized, continuously updated record of the things the owner owns, makes, plans and manages, with minimal intervention. It should work for its owner, not create more work.

**V1 = the Homegirl shell + Pattern Library** (sewing, knitting, crochet patterns) **+ Project Studio** (a light list of craft projects and commitment windows that earn XP; added in the December 2026 sprint) **+ Whimsy Shop** (its own app at `/shop`, where XP earned in Project Studio buys treats; its data lives with Project Studio's) **+ Book Counter** (a tally of books finished this year, at the owner's request; one number and a + button) **+ The Bookshelf** (reading, at `/bookshelf`; its own domain with its own tables. Read `docs/bookshelf.md` before changing it).

Patterns are added by hand (owner, December 2026; this replaces the spec's automatic-intake acceptance criterion). The owner adds a pattern on `/patterns/new` when they buy one: name, designer, craft, and optionally a link, cover, category and audience. Nothing imports patterns on its own: no email reading and no scheduled Ravelry sync. Adding a pattern never creates a project or touches a window. Covers and details for patterns already in the library are still looked up nightly.

## Principles (non-negotiable)

- Automate enrichment, categorization and linking; ask only when automation can't resolve something.
- **Never fabricate.** A missing value stays blank. Descriptions are never written by a model. Placeholders are plain (name only), never stock or generated images.
- Record where every value came from. **Manual corrections always win** over later automated runs; clearing a field by hand is a manual value too.
- Uncertain results go to a passive review queue — no notifications, no badge pressure beyond a quiet count.
- Pattern Library organizes resources; it **never tracks progress**. No counters, timers, progress %, checklists, schedules, journals, streaks or productivity metrics. One exception (owner, December 2026): a pattern's page lists the projects that use it and says how many were completed. It's read from Project Studio, never stored on the pattern.
- Ratings and reviews are about the pattern, not the garment made from it, and are always optional. A missing rating is never zero. Notes on one make live on its project (`alterations`, `notes`). Finishing a project may offer to rate its patterns; the offer never blocks completion, never replaces an earlier answer unless the owner changes it, and never touches XP.
- Project Studio tracks only a project's status (Planned, In progress, Paused, Completed). The only progress it shows is how many of a commitment window's projects are finished. XP rewards completion, never speed, frequency or hours. No row or stitch counters, timers, per-project percentages, deadlines, journals, daily logs, streaks, levels, leaderboards, XP expiry or inactivity penalties.
- The XP ledger is append-only and owned by the database: awards, reversals and spending are written by triggers and security-definer functions, the balance never goes below zero, and past projects earn XP only when the owner chooses. Redeeming a reward never moves real money.
- The Bookshelf is for enjoying reading, not measuring output: no XP, streaks, reading goals, windows, check-ins, required page updates, social features, notifications or guilt. Missing ratings are never zero, putting a book down is a fine outcome, and Claude is asked only when the owner presses the button. It follows the owner's Google Sheet with a one-way daily sync (owner, December 2026): the sheet is only read, edits made in The Bookshelf win, and nothing is deleted.
- Garment illustrations in `public/garments/` are presentation-only fallbacks. Never store them as covers or drawings, and never present them as a picture of a specific pattern.
- Book Counter is only a tally: one count per local calendar year, a +, and an undo. No titles, authors, covers, goals, progress bars, logs, timers, streaks, statistics or history views. Titles and history live in The Bookshelf, which doesn't feed the counter.
- All data is exportable (CSV + JSON of every table, zip of images).
- Build only for the domain in hand. No universal record abstraction until a second domain needs one.
- Every write is keyed and idempotent: deterministic keys + unique constraints + upserts. Reprocessing changes nothing. The model proposes matches; constraints decide what exists.
- Deterministic first, model last: known-sender parsers, key-based matching and rule-based classification before any Claude Haiku fallback. Fallback results are stored against their source so they are never paid for twice.
- Keep no copies of pattern files — link to where they live.

## Out of scope for V1

Automatic pattern imports (turned off by the owner, December 2026), Purchases & Deliveries, personality/face system, voice, fabric/yarn/notions inventory (shopping goals count slots, not stash), mobile apps, custom domain, device-specific layouts, paper-pattern storage locations, copies of pattern PDFs. Do not build these.

## Stack (defaults; swap only for a simpler fit)

- Supabase — Postgres, storage, auth (single user), scheduled jobs (pg_cron + Edge Functions, one queue item per call)
- Next.js on Vercel, deployed from GitHub
- Ravelry API with a personal key (library sync, only when the owner presses the button on Sources)
- Dormant: the receipt-email pipeline in `src/lib/intake/` (parsers, Takeout reader, Claude Haiku fallback). Nothing calls it except `nightly.ts`, which only runs enrichment. Don't reconnect it unless the owner asks.

The Pi, phone and laptop are independent clients; the Pi only runs Chromium in kiosk mode pointed at the hosted app.

## Data model

Eight pattern-specific tables: `patterns`, `designers`, `acquisitions`, `copies`, `resources`, `sources`, `assets`, `field_values` (+ `jobs`, `review_items`, `enrichment_runs`, `preferences`). `pattern_reviews` holds the owner's rating and review, one row per pattern at most. `project_patterns` links projects and patterns, many to many; deleting either side removes only the link. `projects.pattern_id` is superseded by it: kept for history, neither read nor written by the app. Project Studio has `projects`, `commitment_windows`, `commitments` (one per project, ever, with its XP), `xp_entries` (the ledger), `rewards`, `reward_tiers` (five fixed keys; a reward's price is its tier's, set by the database; repricing a tier never touches redeemed rewards or the ledger) and `reward_redemptions`. A window is a flexible plan: while it's open, unfinished projects can be added, moved back to the backlog, swapped and reordered, and none of that writes to the ledger. `commitments.position` is the order. Finished projects stay, with their XP. A window completes when its last unfinished project is finished; if the last unfinished one was moved out instead, the owner wraps it up (`finish_window`), which pays the bonus once. Window names are optional and never made up: no "Window 2". The older `shopping_goals`, `goal_slots` and `goal_slot_projects` keep their rows for history and export but are no longer shown. Book Counter has `book_tallies`: one row per press, keyed by an id the browser makes, with the local year. The Bookshelf has 28 tables (`books`, `readings`, `series`, `book_access`, `reading_subscriptions`, `book_clubs`, `book_sheets` and their children); a book, a reading of it and a copy of it are separate records. New tables must be added to `EXPORT_TABLES` in `src/lib/export/tables.ts` (a test enforces this). Craft is a first-class field. Format, acquisition method, collection/membership and seller are separate fields. See the spec for fields, deterministic keys and release-type handling.

## Engineering rules

- Presentation is kept apart from data and logic, built on design tokens and plain components, so the Figma visual direction can land without touching the pipeline.
- Every page, API route and stored image requires a signed-in session; row-level security limits every table to the owner. Background jobs use the narrowest role they need.
- **Never commit** original receipts, private download links, personal details or credentials. Failed receipts become test fixtures only after sanitizing (names, addresses, emails, order numbers, download links, tracking tokens → placeholders). CI secret-scanning blocks emails, tokens and signed URLs.
- Every receipt that fails to parse becomes a sanitized fixture; fixing a layout = add fixture, make it pass.
- Changes reach `main` through pull requests the owner approves.

## Working in this repo

- Next.js 16 (App Router, Cache Components, `src/proxy.ts` instead of middleware). APIs differ from older versions: read `node_modules/next/dist/docs/` before writing framework code (see AGENTS.md).
- Layout: `src/ui/` is the presentation layer (tokens and plain components from Figma). `src/app/` is routes. `src/lib/` holds data and logic. `supabase/migrations/` holds the schema. `scripts/` holds CI and fixture tools. Apps are listed in `src/app/_components/destinations.ts`; an app can restyle itself with a `[data-app]` block in `src/ui/tokens.css`.
- Design source: Figma file "Homegirl" (key `HZXGAbYOOnpNDa89h0J9I3`). Colors and type live in `src/ui/tokens.css`; use the tokens, never hardcoded values.
- Auth: `requireOwner()` in `src/lib/auth.ts` is the data access layer. Call it in every Server Action and every server read of personal data. The proxy check alone is not enough.
- `normalizeKey()` in `src/lib/keys.ts` must stay identical to `public.normalize_key()` in SQL.
- Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:secrets`, `npm run build`.

## Build plan

1. Foundation (built; see docs/setup.md for the account steps) — repo, Supabase, Vercel, sign-in, empty shell with app switcher, Pi kiosk; keyed schema, fixture sanitizer, secret scanning.
2. Import the seed catalog (built; upload on Sources) — 194-row CSV.
3. Enrich the backfill (top 6 sewing designers first); review queue; inline editing with manual-wins.
4. Live intake (Resend, Gmail filter, Ravelry sync, Sources page, failure alert). Turned off December 2026 in favor of adding patterns by hand. (Resend webhook, pipeline, Shopify parser, Sources panel and nightly alert built; Claude Haiku reader for unfamiliar receipts; daily Ravelry library sync, set up in docs/setup.md §7.)
5. Historical import (Takeout + full Ravelry sync). (Takeout upload built, then removed with email intake.)
6. Browsing (grid/list, cover/drawing toggle, favorites, sorting), styled from Figma. (Built in the December 2026 sprint, with garment fallbacks, the new palette, the clock launcher and data export.)
7. Project Studio — projects by status (built in the December 2026 sprint), then commitment windows, XP and the Whimsy Shop, replacing shopping goals.
8. The Bookshelf — reading (built December 2026; see `docs/bookshelf.md`).
9. Pattern ratings, and patterns attached to projects (built December 2026).

Future roadmap, not now: Purchases & Deliveries; personality, face and voice. See `docs/implementation-log.md` for what landed and what's blocked.
