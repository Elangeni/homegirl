# Homegirl — agent guide

The source of truth is the living spec: **Homegirl V1 Spec: Shell and Pattern Library**
(https://claude.ai/artifact/WFuRrDAyUhMca87pqL2Rwf). Read it before building. If this file and the spec disagree, the spec wins.

## What Homegirl is

A personal operating system that keeps an organized, continuously updated record of the things the owner owns, makes, plans and manages, with minimal intervention. It should work for its owner, not create more work.

**V1 = the Homegirl shell + Pattern Library** (sewing, knitting, crochet patterns) **+ Project Studio** (a light list of craft projects and shopping goals; added in the December 2026 sprint) **+ Book Counter** (a tally of books finished this year, at the owner's request; one number and a + button).

Acceptance criterion: the owner buys a pattern, and by the next day it is in the library with its cover image (or line drawing) and whatever metadata exists — with no forwarding, uploading, approving, or re-logging-in after one-time setup.

## Principles (non-negotiable)

- Automate collection, enrichment, categorization and linking; ask only when automation can't resolve something.
- **Never fabricate.** A missing value stays blank. Descriptions are never written by a model. Placeholders are plain (name only), never stock or generated images.
- Record where every value came from. **Manual corrections always win** over later automated runs; clearing a field by hand is a manual value too.
- Uncertain results go to a passive review queue — no notifications, no badge pressure beyond a quiet count.
- Pattern Library organizes resources; it **never tracks progress**. No counters, timers, progress %, checklists, schedules, journals, streaks or productivity metrics.
- Project Studio tracks only a project's status (Planned, In progress, Paused, Completed). The one aggregate it shows is a shopping goal's slot count. No row or stitch counters, timers, per-project percentages, deadlines, journals, daily logs, streaks or achievements.
- Garment illustrations in `public/garments/` are presentation-only fallbacks. Never store them as covers or drawings, and never present them as a picture of a specific pattern.
- Book Counter is only a tally: one count per local calendar year, a +, and an undo. No titles, authors, covers, goals, progress bars, logs, timers, streaks, statistics or history views.
- All data is exportable (CSV + JSON of every table, zip of images).
- Build only for the domain in hand. No universal record abstraction until a second domain needs one.
- Every write is keyed and idempotent: deterministic keys + unique constraints + upserts. Reprocessing changes nothing. The model proposes matches; constraints decide what exists.
- Deterministic first, model last: known-sender parsers, key-based matching and rule-based classification before any Claude Haiku fallback. Fallback results are stored against their source so they are never paid for twice.
- Keep no copies of pattern files — link to where they live.

**V2 in progress: Purchases & Deliveries** — spec: **Homegirl V2 Spec: Purchases & Deliveries** (https://claude.ai/artifact/XPJ4JagecLo2pfwmHLHwNM). Built in milestones, one PR each. M1 (orders from email, order history at `/deliveries`) is built. Rules: dates only as a carrier or merchant stated them (never estimated); no addresses stored; no budgeting, spending totals, analytics, wishlists, notifications or automated purchases. Tracking provider: Ship24 Free (10 shipments a month), added only in M3.

## Out of scope for V1

Personality/face system, voice, fabric/yarn/notions inventory (shopping goals count slots, not stash), mobile apps, custom domain, device-specific layouts, paper-pattern storage locations, copies of pattern PDFs. Do not build these.

## Stack (defaults; swap only for a simpler fit)

- Supabase — Postgres, storage, auth (single user), scheduled jobs (pg_cron + Edge Functions, one queue item per call)
- Next.js on Vercel, deployed from GitHub
- Resend inbound address ← Gmail filter; signed (Svix) webhook → Supabase function
- Ravelry API with a personal key (daily library sync)
- Claude Haiku with structured output, fallback only

The Pi, phone and laptop are independent clients; the Pi only runs Chromium in kiosk mode pointed at the hosted app.

## Data model

Eight pattern-specific tables: `patterns`, `designers`, `acquisitions`, `copies`, `resources`, `sources`, `assets`, `field_values` (+ `jobs`, `review_items`, `enrichment_runs`, `preferences`). Project Studio has `projects`, `shopping_goals`, `goal_slots` and `goal_slot_projects`: a goal's slots are its fixed baseline, and a slot earns one credit when any of its projects is completed. Book Counter has `book_tallies`: one row per press, keyed by an id the browser makes, with the local year. Purchases has `merchants`, `orders`, `order_lines` and `order_sources`: every receipt email becomes an order (keyed on merchant + order number); a pattern line also goes to Pattern Library from the same source, and `order_lines.acquisition_id` links the two. New tables must be added to `EXPORT_TABLES` in `src/lib/export/tables.ts` (a test enforces this). Craft is a first-class field. Format, acquisition method, collection/membership and seller are separate fields. See the spec for fields, deterministic keys and release-type handling.

## Engineering rules

- Presentation is kept apart from data and logic, built on design tokens and plain components, so the Figma visual direction can land without touching the pipeline.
- Every page, API route and stored image requires a signed-in session; row-level security limits every table to the owner. Background jobs use the narrowest role they need.
- **Never commit** original receipts, private download links, personal details or credentials. Failed receipts become test fixtures only after sanitizing (names, addresses, emails, order numbers, download links, tracking tokens → placeholders). CI secret-scanning blocks emails, tokens and signed URLs.
- Every receipt that fails to parse becomes a sanitized fixture; fixing a layout = add fixture, make it pass.
- Changes reach `main` through pull requests the owner approves.

## Working in this repo

- Next.js 16 (App Router, Cache Components, `src/proxy.ts` instead of middleware). APIs differ from older versions: read `node_modules/next/dist/docs/` before writing framework code (see AGENTS.md).
- Layout: `src/ui/` is the presentation layer (tokens and plain components from Figma). `src/app/` is routes. `src/lib/` holds data and logic. `supabase/migrations/` holds the schema. `scripts/` holds CI and fixture tools.
- Design source: Figma file "Homegirl" (key `HZXGAbYOOnpNDa89h0J9I3`). Colors and type live in `src/ui/tokens.css`; use the tokens, never hardcoded values.
- Auth: `requireOwner()` in `src/lib/auth.ts` is the data access layer. Call it in every Server Action and every server read of personal data. The proxy check alone is not enough.
- `normalizeKey()` in `src/lib/keys.ts` must stay identical to `public.normalize_key()` in SQL.
- Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:secrets`, `npm run build`.

## Build plan

1. Foundation (built; see docs/setup.md for the account steps) — repo, Supabase, Vercel, sign-in, empty shell with app switcher, Pi kiosk; keyed schema, fixture sanitizer, secret scanning.
2. Import the seed catalog (built; upload on Sources) — 194-row CSV.
3. Enrich the backfill (top 6 sewing designers first); review queue; inline editing with manual-wins.
4. Live intake (Resend, Gmail filter, Ravelry sync, Sources page, failure alert) — the acceptance test. (Resend webhook, pipeline, Shopify parser, Sources panel and nightly alert built; Claude Haiku reader for unfamiliar receipts; daily Ravelry library sync, set up in docs/setup.md §7.)
5. Historical import (Takeout + full Ravelry sync). (Takeout upload on Sources built; see docs/setup.md §7.)
6. Browsing (grid/list, cover/drawing toggle, favorites, sorting), styled from Figma. (Built in the December 2026 sprint, with garment fallbacks, the new palette, the clock launcher and data export.)
7. Project Studio — projects by status, and shopping goals with a fixed baseline. (Built in the December 2026 sprint.)
8. Purchases & Deliveries (V2), in five milestones per its spec. M1, orders from email, is built.

Future roadmap, not now: personality, face and voice. See `docs/implementation-log.md` for what landed and what's blocked.
