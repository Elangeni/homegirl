# Implementation log

A running record of what landed, the decisions behind it, and what's blocked. Newest first.

## December 2026, pattern ratings and projects (branch `pattern-ratings-and-projects`)

At the owner's request: patterns can be rated and reviewed, and projects can use any number of patterns from the library.

| Area | What it does | How it was checked |
| --- | --- | --- |
| Ratings and reviews | On a pattern's page, one press on the stars saves an overall rating (1 to 5, in halves). "Write a review" opens the rest, all optional: four detail ratings, make it again, a review, notes for next time and suggested alterations. Everything can be edited, cleared or removed. Cards show stars only when there's a rating. | Unit and database tests; rated, edited and seen on the row and page in the browser. |
| Library filters | Filter by rating, unrated and make it again; sort by highest rated, unrated first and would make again. | Unit tests; filters used in the browser. |
| Patterns on projects | A searchable picker (cover, name, designer, rating) in quick add, the project page, the Studio's window and Edit window. A missing pattern can be added inside the picker and is attached at once. Attach, replace and detach save immediately. | Database tests, including moves between window and backlog; each action used in the browser. |
| Usage on a pattern's page | Projects grouped by status with photo, finish date, alterations and notes, how many times it's been made, and "Start another project". | Database tests; used in the browser. |
| After finishing | A small card offers to rate the pattern. It starts from saved answers and sends only what changed. It can be dismissed, and the project is already saved and its XP awarded. | Both a new and an existing rating in the browser. |
| Deleting a pattern | New. Asks first and says what goes and what stays. Projects keep their notes and photo. | Database test; used in the browser. |

Known limits: a project still has one photo. A deleted pattern that's still in the owner's Ravelry library can come back when they press the Ravelry sync button.

**Migration** `20261223000000_pattern_reviews_and_links.sql`: adds `pattern_reviews`, `project_patterns` and `projects.alterations`, copies existing `projects.pattern_id` links across, and keeps a trigger so the previous version of the app still works against the new schema. Apply it before deploying.

## December 2026, The Bookshelf (branch `bookshelf`)

A reading app at `/bookshelf`, and an app switcher in the header of every page. Its plan, decisions and definitions are in [bookshelf.md](bookshelf.md).

| Area | What it does | How it was checked |
| --- | --- | --- |
| App switcher | "Apps" in the header lists every Homegirl app, grouped. It and the home screen read one list. | In the browser: opens, closes with Escape, focus returns. The craft apps look the same as before. |
| Library and readings | Covers or table, 12 filters, bulk tagging, duplicate finding, lookup or manual entry. Rereads and put-down books keep their own history. | Unit and database tests; reread, finish and put-down used in the browser. |
| To read, series, borrowing, subscriptions, clubs | Reorder and random pick; next installment; loans and holds; cost per finished book; selections, meetings and notes. | Unit and database tests; each page seen in the browser. |
| Import and export | CSV and XLSX with mapping, preview and a safe retry; reading log, full JSON, CSV tables and covers out. | Tests, and a deliberately messy CSV imported twice in the browser. The owner's own tracker hasn't been tried. |
| Insights and fingerprint | Defined statistics with sample sizes; bars open to their books; patterns with the books behind them; optional Claude summary. | Unit and database tests. Claude was tested with a stand-in, not a real key. |
| Judge a book by its cover | Covers only, from the shelf or Open Library; details and reasons after turning one over. | Tests; used in the browser, including adding a book. |

Found and fixed while checking: two pages failed because the server read lists from a client file; books with no cover broke the shelf layout; one bad date could flip a whole column to day-first; "Le Guin, Ursula K." imported as two people.

**Migration** `20261222100000_bookshelf.sql`: 26 new tables and a private `book-covers` bucket. Changes nothing that exists. Apply it before deploying.

## December 2026, patterns added by hand and flexible windows (branch `manual-patterns-flexible-windows`)

At the owner's request: patterns are added on purpose rather than imported, and a project window can change when plans do.

| Area | What it does | How it was checked |
| --- | --- | --- |
| Add pattern | `/patterns/new`, from a button in the library: name, designer, craft, and optionally a link, cover photo, category and audience. The typed values are marked as the owner's, so lookups never replace them. A pattern already in the library is pointed to, not duplicated. Photos over 3 MB are shrunk in the browser, here and when changing an image. A link to a shop Homegirl can read fills in blanks, as editing a link already did. No project, window or purchase record is made. Everything stays editable on the pattern's page. | 5 database tests. In the browser at phone width: added a pattern with an 18.8 MB photo; a duplicate kept the form filled in. |
| Imports off | The Resend webhook route, the Takeout upload and the intake panel are gone. The nightly job only looks up covers and details for patterns already in the library. Ravelry syncs only from its button. No imported rows were touched. The email pipeline's code stays in `src/lib/intake/`, unused. | A unit test with every old credential set: no email, Ravelry or network calls. |
| Window names | Optional. A named window shows its name with "3 of 9 projects completed" underneath; an unnamed one just shows the progress. Numbered names are gone. | Unit tests; both seen in the browser. |
| Edit window | One screen from "Edit window": rename, reorder, swap in place, send to the backlog, add. The Studio now shows the window's projects in its panel and everything else under Backlog. | 12 database tests; each action used in the browser at phone width. |
| XP | Editing never writes to the ledger. Before, removing the last unfinished project completed the window and paid the bonus; now the window waits, and the owner wraps it up or adds another project. Finished projects can't be removed or swapped out. Finished projects can only be counted when starting a window, not added to one in progress. | The database tests above; the earlier XP tests still pass. |

**Migration** `20261222000000_flexible_windows.sql`: adds `commitments.position` (filled from the existing order), replaces `add_commitments` and `remove_commitment` with the same signatures, and adds `swap_commitment`, `reorder_commitments` and `finish_window`. Apply it before deploying.

## December 2026, Whimsy Shop as its own app (branch `whimsy-shop-app`)

The Whimsy Shop is now its own app on the home screen, with a vanilla storefront icon (a blush awning and a sparkle), next to Project Studio and Book Counter. It lives at `/shop`, and the old `/projects/shop` links redirect there permanently. Data, XP and tiers are unchanged: XP is still earned in Project Studio, whose balance token links to the shop. Reward tiers moved into a "Whimsy Shop" section of Settings.

## December 2026, commitment windows, XP and the Whimsy Shop (branch `whimsy-shop`)

At the owner's request, Project Studio replaces the 60%-of-the-backlog shopping goal with commitment windows that earn XP, and a Whimsy Shop where XP buys treats. The loop: commit to projects, finish them, earn XP, finish the window for a bonus, spend XP on rewards.

| Area | What it does | How it was checked |
| --- | --- | --- |
| Windows | A window is a set of existing projects (no copies) the owner commits to finishing, each worth XP (Small 10, Standard 20, Complex 40, or a custom amount). The name is optional; unnamed ones read "Window 2". The bonus defaults to 50. Completion only: no dates, deadlines or pace. One window is open at a time. A window completes on its own when every commitment is done. Finished windows are listed at `/projects/windows`. Unfinished commitments can be removed or repriced; a window with no XP history can be deleted. | 8 database tests against a local Supabase. In the browser: started a window from the form, finished it from the Studio list. |
| XP ledger | `xp_entries` is append-only, and the balance is its sum. A Postgres trigger on project status writes the awards, so XP arrives however a project is completed. Each commitment holds at most one live award and each window one live bonus. Reopening a project writes a reversing correction, and reopens the window and reverses its bonus if needed. Every XP write takes a per-owner advisory lock. A trigger refuses any entry that would take the balance below zero, so reopening a project whose XP was spent is refused until a redemption is undone. The owner can read the ledger but can't write it: writes go only through security-definer functions that check `auth.uid()`. Projects already completed earn nothing unless the owner ticks "Count finished projects" when adding them. | A SQL scenario run as the signed-in owner and as another account: repeated completes, reopen and re-complete, window bonus reversal, direct ledger inserts and pointer updates refused, debt refused. Also covered by the database tests above. |
| Whimsy Shop | `/shop`: the balance, an image-forward shelf (prices come from tiers, see below) (an uploaded image, an https image link, or a plain title tile, never stock art), a price tag on each card, and whether it's within reach. Redeem asks for confirmation, then one transaction checks the balance, records the redemption and spends the XP. The redemption id is made in the browser, so a retry spends once. A reward can have one live redemption. Claimed treats keep their product link and can be undone, which refunds the XP and puts the reward back. The XP history is a collapsed drawer. | In the browser at desktop and phone width: redeemed and saw the treat card. Undo is covered by the database tests. 10 unit tests for the XP rules. |
| Reward tiers | Rewards are priced by tier, not by hand: Little Indulgence 30, Lovely Treat 60, Special Treasure 100, Luxury Reward 200, Grand Reward 400. Adding a reward takes a name, an image (upload or link), a tier and an optional product link. Each tier has its own look, built from the palette: a vanilla dotted blossom, a blush heart, a seafoam star, a coral diamond and a charcoal crown. Cards show the tier and the price. The shelf filters by tier and by "Within reach". Names and costs are edited in Settings → Whimsy Shop reward tiers. In `reward_tiers`, the five keys are fixed and made on first use. The database sets a reward's price from its tier, and the owner can't write a price. Repricing a tier reprices the rewards on the shelf. Redeemed rewards keep the price paid, the ledger is untouched, and an undone redemption returns at the current tier price. Rewards from before tiers go to the cheapest tier that covers their old price. The migration adds the starter shelf once, with Stationery set and Wax seal kit at Lovely Treat and Personalized library embosser at Special Treasure; a preference marks it done, so a reward removed by hand doesn't come back. | Database tests cover tier defaults, a required tier, repricing the shelf but not history or the ledger, refused direct price writes, and the undo price. A SQL check ran against the migrated local data. 2 unit tests. In the browser: the starter set showed, a Grand reward was added through the form, both filters worked, and repricing Lovely Treat to 75 in Settings moved both of its rewards. |
| Celebrations | Earning XP shows a small "+40 XP" toast with a burst. Finishing a window shows a "Window complete" card with full confetti and the bonus. Redeeming shows "Treat unlocked" with the product link. These moments are read from what the change wrote to the ledger. Nothing is stored, and with reduced motion there's no confetti. | Each moment was seen in the browser. |

Shopping goal tables and rows stay in the database and the export; the app no longer shows or creates them. New tables (`commitment_windows`, `commitments`, `rewards`, `reward_tiers`, `reward_redemptions`, `xp_entries`) are in the export, and reward images are in the image zip.

Out of scope, on purpose: levels, streaks, time tracking, per-project percentages, deadlines, leaderboards, expiry and penalties.

## December 2026, Book Counter (branch `book-counter`)

A small app, at the owner's request, that counts books finished this calendar year.

| Area | What it does | How it was checked |
| --- | --- | --- |
| Data | `book_tallies` has one row per press. The id is made by the browser, so a repeated request counts once. The year is the device's local year, which the server accepts only when it's within a day of UTC's. This year's count is the rows for this year. Earlier years stay in the table and in the export, but no page shows them. Undo deletes the press just made, by its id. Owner-only row-level security. | 3 unit tests. 5 database tests as the signed-in owner: a repeated press counts once, each year starts at zero and earlier years are kept, undo, someone else can't read or add, years out of range are refused. |
| Page | `/books` shows the year, a split-flap board (charcoal cards, vanilla digits, seafoam pins), "Books read" and a large coral +. A changed digit flips: the old top half falls and the new bottom half drops. A quiet Undo shows for 8 seconds after a press. The page rechecks the local year every minute and on wake, so January 1 starts at zero. No flip with reduced motion. | In the browser: the count survives a reload, + adds, Undo takes it back. Checked on the Pi's 800×480 screen and on the launcher. |

Out of scope, on purpose: titles, authors, covers, goals, progress bars, logs, timers, streaks, statistics and history views.

## December 2026, Liquid Glass visuals (branch `liquid-glass-launcher`)

The visual direction follows Apple's Liquid Glass. It's built only from tokens in `src/ui/tokens.css` (glass fills, tints, rim, blur, highlight, shadows and radii), so the pipeline is untouched.

- **Backdrop.** The page has a soft fixed backdrop of the palette's seafoam, blush and coral, so the glass has color to refract.
- **Launcher.**
  - App icons are 10% larger: 88→97px, 68→75px on phones, 72→79px on the Pi.
  - Each icon has a glass sheen (bright rim, top highlight) and lifts on hover.
  - The clock panel is translucent seafoam glass with rounded-square corners (30px), lighter than the solid band it replaces.
- **Shell.**
  - The system bar is sticky frosted glass.
  - Buttons are glass capsules.
  - Notices, the filters box, stats, the goal panel and the masthead are rounded glass cards.
  - Fields and selects are rounded and frosted.
  - Segmented toggles are one capsule with a raised selected segment.
  - Favorite stars sit in round glass buttons, and goal slots are pills.
- **Fallbacks.** Without backdrop blur, the layers turn nearly opaque. With "reduce transparency", they're solid. With "reduce motion", there are no lift or scale transitions.
- **Text.** Text stays charcoal on every layer, so the contrast table below still holds.

Checked in the browser on the home screen, Pattern Library and Project Studio, at phone width and on the Pi's 800×480 screen.

## December 2026, email history from Google Takeout (branch `takeout-import`)

| Area | What it does | How it was checked |
| --- | --- | --- |
| Reading the mailbox | `src/lib/intake/mbox.ts` reads a Takeout `.mbox` without dependencies. It splits messages and undoes `>From` escaping, unfolds headers and decodes encoded words, walks nested MIME parts, decodes base64 and quoted-printable in the stated charset, and drops attachments unread. The browser reads the file a chunk at a time, so a large mailbox never loads whole. | 6 unit tests. |
| Choosing emails | The same words as the Gmail filter, so history is chosen like new mail. It can be turned off on the form. Only chosen emails leave the laptop, in batches of up to 40 (and under 3 MB). | Unit test. |
| Keeping them | `recordTakeout` runs as the signed-in owner. It creates an email source keyed by Message-ID, keeps the email privately and queues its parse step. A forwarded email with the same Message-ID is left as it is. A new storage policy (`20261210000000_takeout_upload.sql`) lets the owner add files only to their own folder. | 5 database tests as the owner: kept and queued, a re-upload changes nothing, read by the nightly pipeline with the right date, a forwarded copy wins, no writing into another folder. |
| Reading them | Unchanged: the nightly run reads them with the deterministic parsers, then Claude Haiku within its cap. | Database test. |

### Known gaps

- Reading is the nightly run's intake budget, about a minute a night, so a few hundred emails take a few nights.
- 8-bit bodies in a charset other than UTF-8 are read as UTF-8. Base64 and quoted-printable bodies, the usual case, are decoded properly.

## December 2026, Ravelry library sync (branch `ravelry-sync`)

| Area | What it does | How it was checked |
| --- | --- | --- |
| Sync | Each night (and from **Sync Ravelry now** on Sources) it lists the whole Ravelry library, a few requests, and files only the items not yet kept as sources. It works in batches of 10 within a time budget, so a large first sync spreads over several runs. Each library item is a source (`ravelry`, `volume:<id>`). A single-pattern item gives one acquisition. A book, magazine or booklet gives one per pattern, with its title as the collection. If Ravelry doesn't list a book's patterns, it's flagged for review. Weaving and other crafts outside the library are skipped. Read-only: GET requests only, one per second. | 8 unit tests for the plan. 4 database tests with a stand-in Ravelry: waits when out of time, files the library, does nothing on a re-run, keeps a hand-edited description. |
| Matching | Patterns are keyed by Ravelry pattern ID first, then the usual pattern number, aliases and designer + name. A pattern already in the library from a receipt gains its Ravelry ID instead of being duplicated. | Database test. |
| Details | Description, category, sizes, yarn weight, yardage, gauge, and needle and hook sizes, as Ravelry states them, with the library item as their source. The Ravelry page becomes the pattern's product link, so the designer-site lookup leaves these patterns alone. No price; free patterns are filed as free and the rest as purchases. | Unit tests. |
| Files and covers | PDF items get a `pattern_pdf` resource that links to the pattern's Ravelry page. Nothing is copied. The cover is the pattern page's lead photo, preferring one the designer uploaded, stored privately with its source URL. Existing covers and hand-chosen images are left alone. | Database test. |

Not yet tried against the real Ravelry API from here: the keys are only in Vercel. The first **Sync Ravelry now** is that test.

### Known gaps

- If saving a cover fails after its item was filed, the cover isn't retried, because the item counts as done.
- An item removed from Ravelry stays in Homegirl.
- A Ravelry purchase and its receipt email only meet when the designer and name match. Receipts don't carry a Ravelry ID yet.

## December 2026, wording-based intake and the Claude Haiku reader (branch `haiku-receipt-reader`)

The Gmail filter now matches pattern purchases by their wording, not by a list of shops, so a new seller needs no setup. Two things make that safe.

| Area | What it does | How it was checked |
| --- | --- | --- |
| Discarding | An email that isn't a pattern purchase is forgotten. That covers a parsed receipt whose every line is clearly something else, and an email the model calls "not a pattern purchase". Homegirl deletes its kept copy and clears the sender and subject, keeping only a note so the email isn't processed again. A product option such as "Pattern: Floral" doesn't count as a pattern. A line whose own words say pattern, PDF or download overrules the model, and the email stays unreadable rather than being discarded. | Unit tests. Database tests: the copy is deleted, sender and subject are cleared, nothing is filed, and a redelivery does nothing. |
| Claude Haiku reader | Runs only when no deterministic parser recognizes the email. It uses `claude-haiku-5-5` with structured output, at low effort. Every value is checked against the email: titles, seller and order number that aren't in it are dropped. Formats come from the line's own words first. Readings are stored in `model_readings` (unique per email, purpose and prompt version), so an email is never paid for twice. Each call is recorded, even one that gave nothing usable. A monthly cap applies (`HOMEGIRL_MODEL_MONTHLY_CAP_USD`, default US$1). If the reader is off or the cap is reached, emails wait and are re-read once it's available. | 7 unit tests. 6 database tests with a stand-in model: waits while off, waits at the cap, reads and files once on, reuses the stored reading, forgets a clothing receipt, ignores a redelivery. **Not yet tested against the real API**: there was no Anthropic key on this machine. |
| Sources | Adds an Ignored count, this month's model spend against the cap, and each unreadable email's reason. | Checked in the browser with local data. |

## December 2026, live intake and celebrations (branch `intake-and-celebrations`)

### What landed

| Area | What it does | How it was checked |
| --- | --- | --- |
| Celebrations | Completing a project that fills a shopping-goal slot shows a toast with confetti ("2 of 9 done"). Completing the last needed slot opens a "Goal reached" dialog with a fuller confetti rain. It compares open goals before and after the status change, and stores nothing. With reduced motion there is no confetti. The dialog focuses its button and closes with Escape. | 11 model tests (`celebrationFor`); both moments were checked in the browser at 1024×600. |
| Receipt webhook | `POST /api/inbound/resend` verifies the Svix signature with a five-minute replay window before reading anything. It records the email as a source (keyed by Message-ID) with a `fetch` job, answers at once, then tries to process it. | 5 signature unit tests. On the local dev server, a correctly signed request was accepted; tampered, stale and wrongly signed requests got 401. |
| Pipeline | Jobs run `fetch` (reads the full email from Resend's API and keeps it as JSON in the private `inbound-email` bucket) and then `parse`. Parsing is deterministic: a parser for Shopify order confirmations and one for Gmail's forwarding confirmation. A readable receipt goes through the same keyed writer as the seed import, now recording seller and order number, so the same order arriving twice is reused rather than doubled. Failed steps retry with backoff (1, 2, 4… hours, five tries). Unreadable emails are marked, not failed, and re-read when `PARSER_VERSION` rises. | 17 unit tests (parsers, plan, svix). 5 database tests against a local Supabase with a stand-in for Resend: a webhook firing twice gives one source; a receipt gives patterns and acquisitions; reprocessing changes nothing; the Gmail confirmation is noted; unknown mail is unreadable; a failed fetch is retried later. |
| Nightly run | `/api/cron/nightly` replaces `/api/cron/enrich`. It processes intake first, then runs an enrichment batch, and logs to `nightly_runs`. If two nights in a row fail, it emails the owner once through Resend. | 4 unit tests for the alert rule. Not yet run on Vercel. |
| Sources page | A Live intake section shows the setup still missing, the Gmail forwarding confirmation link and code (for a week), counts (received, read, waiting, unreadable, failed), the last nightly run, recognized senders, and unreadable emails (sender, subject and date only). | Checked in the browser with the synthetic receipts fed through the real pipeline locally. |
| Writer | Every read in the import writer is now scoped to the owner, since the job client bypasses row-level security. Crafts come from the source when it states one. | Seed and intake tests. |

### Blockers and manual steps

1. **Resend setup** (`docs/setup.md` §7): account, receiving address, API key, `email.received` webhook and its secret, Gmail forwarding and filter. Then add `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `HOMEGIRL_INBOUND_ADDRESS` in Vercel.
2. **Apply the migration** `20261208000000_live_intake.sql` with `supabase db push`. It is additive.
3. **Ravelry sync is blocked.** The API docs and the Developer Agreement are behind a Ravelry login, and the spec says to read the agreement before building. Next step: read the agreement, create a personal read-only key, and share the relevant docs pages (or paste them).
4. **Historical import (milestone 5)** depends on the Ravelry sync and on parsers for real receipts. A Takeout `.mbox` import can reuse this pipeline (each message becomes an email source and a `parse` job) once real receipts have been seen.
5. **Supabase plan.** The spec asks for Pro before relying on unattended intake (Free projects pause after a week without activity). That is a paid upgrade, so it's your call.

### Known gaps

- Parsers are proven only against synthetic fixtures written to match Shopify's default template. The first real receipts will show which layouts need parsers.
- No model fallback for unreadable receipts. Claude Haiku would be paid API usage, so it waits for your approval.
- The webhook uses the secret-key job client. A narrower insert-only role (source and job rows only) would better match "the narrowest role it needs".
- Download links in receipts aren't turned into `resources` yet.
- The fixture sanitizer writes `.eml`, while parser tests read JSON. Converting between them is manual.
- The webhook relies on `soleOwnerId` and refuses if the project ever has more than one account.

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
