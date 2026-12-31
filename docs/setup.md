# Foundation setup

One-time steps that need your accounts. Everything else is built by agents.

## 1. Supabase (Free plan for now)

1. Create a project at [supabase.com](https://supabase.com). Note its **project ref**.
2. Link and push the schema from this repo:

   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```

   This creates the pattern tables with their unique keys, owner-only row-level security, and the private `pattern-images` bucket.
3. **Authentication → Sign In / Providers:** turn **off** "Allow new users to sign up". Homegirl has exactly one user.
4. **Authentication → Users → Add user:** create yourself with email and a password of at least 12 characters. Tick "Auto confirm user".
5. **Authentication → URL Configuration:** set Site URL to your Vercel address and add `https://<your-vercel-address>/auth/confirm` to the redirect URLs.
6. **Authentication → Emails → Reset password:** paste the body of [`supabase/templates/recovery.html`](../supabase/templates/recovery.html).
7. **Project Settings → API keys:** copy the project URL and the **publishable** key. The app itself only ever uses the publishable key. The **secret** key goes only into Vercel's server-side environment for the nightly enrichment job (section 3), never into the browser or the repository.

## 2. Local development

```bash
cp .env.example .env.local   # fill in the two Supabase values
npm install
npm run dev
```

Open <http://localhost:3000>. You land on the sign-in screen. Every page needs a session, and signed out, nothing loads.

### Against a local database (optional)

Docker is needed. This runs Postgres, auth, storage and the REST API locally, with nothing from production:

```bash
supabase start -x studio,imgproxy,vector,logflare,edge-runtime,supavisor,realtime,mailpit
supabase status   # copy the API URL, publishable key and secret key into .env.local
node --env-file=.env.local scripts/local-dev-seed.ts path/to/seed.csv
```

The seed script refuses to run against anything but localhost. It creates a local owner, `owner@example.com` with the password `local-dev-only-password`, and imports the CSV through the same code as the Sources upload. The database tests for Project Studio run only against this local stack:

```bash
HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/projects
```

Checks that CI also runs:

```bash
npm run lint && npm run typecheck && npm test && npm run check:secrets && npm run build
```

## 3. Vercel (Hobby)

1. Import the GitHub repository in Vercel. The framework preset is detected as Next.js.
2. Add the environment variables from `.env.example`. Set `NEXT_PUBLIC_SITE_URL` to the Vercel address.
3. For nightly image enrichment, also add (Production only, not exposed to the browser):
   - `SUPABASE_SECRET_KEY`: Supabase → Project Settings → API keys → Secret key.
   - `CRON_SECRET`: any random string of at least 16 characters, for example from `openssl rand -hex 24`.

   `vercel.json` schedules `/api/cron/nightly` daily at 10:00 UTC. It looks up covers and details for patterns already in the library (it never adds patterns), and records the run in `nightly_runs`. Without these two variables the job refuses to run, and enrichment only happens when you press **Look up details** on Sources.
4. Every merge to `main` deploys. Pull requests get preview deployments.

## 4. After pulling new migrations

New tables arrive as migrations in `supabase/migrations/`. Apply them before (or right after) deploying the code that uses them:

```bash
supabase db push
```

`20261231000000_bookshelf_sheet_sync.sql` must be applied **before** deploying the Google Sheet sync. It only adds two tables.

This is additive: it creates the enrichment run log, browsing preferences, Project Studio tables and the live intake pieces (the `nightly_runs` log and a private `inbound-email` bucket), and changes no existing rows.

`20261222000000_flexible_windows.sql` must be applied **before** deploying the code that uses it: Project Studio reads its new column. The version of the app already running keeps working with it.

`20261222100000_bookshelf.sql` must also be applied **before** deploying The Bookshelf. It only adds tables, functions and a private `book-covers` bucket.

## 5. First image backfill

The library's images come from enrichment, which looks patterns up on the designers' own sites. It is polite (one request at a time per site, honest user agent, robots.txt respected) and resumable: a pattern that's been looked up isn't fetched again until its retry time.

Any of these works:

- **Sources → Look up details:** runs one batch in the browser session. Press it again to continue.
- **Nightly job:** once the Vercel variables above are set, a batch runs every night. Sources shows the last successful run and any sites that blocked it.
- **From your laptop**, for a big first pass:

  ```bash
  SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SECRET_KEY=<secret key> \
    node scripts/enrich-backfill.ts --limit 40 --per-designer 4
  ```

  Start with a small `--limit` sample, check the covers on the library page, then raise it. Flags: `--limit` (patterns in total), `--batch` (patterns per run) and `--per-designer` (cap per designer, for sampling).

## 6. Project Studio shopping goal

The shopping goal's slots name people, so they stay out of this public repository. To set the goal up, open **Project Studio → Set up a shopping goal**. Paste one slot per line, with alternatives joined by ` OR `. Optionally add a craft in parentheses and a status in brackets, for example `Socks (knitting)` or `Tote (leatherwork) [completed]`. Setting up the same goal twice changes nothing.

## 7. Adding patterns

Patterns are added by hand: **Pattern Library → Add pattern**. Nothing is imported automatically.

### Switching off the old email intake

Homegirl no longer reads receipt emails. The app side is off as soon as this version is deployed. These accounts still hold the other half, so clean them up when convenient:

1. **Gmail → Settings → Filters:** delete the filter that forwards pattern receipts. Then remove the forwarding address under **Forwarding and POP/IMAP**.
2. **Resend → Webhooks:** delete the `email.received` webhook. Its address now answers "not found".
3. **Vercel → Environment Variables:** remove `RESEND_WEBHOOK_SECRET`, `HOMEGIRL_INBOUND_ADDRESS` and `HOMEGIRL_MODEL_MONTHLY_CAP_USD`. Keep `ANTHROPIC_API_KEY` only if you want Claude in The Bookshelf (§8); otherwise remove and revoke it.

Keep `RESEND_API_KEY` (and `HOMEGIRL_ALERT_FROM`, if set) if you want the failure alert: one email when the nightly run fails two nights in a row. Without a sender on a domain you've verified in Resend, it only delivers to your Resend account's address.

Patterns, purchases and receipts already imported stay in the library and in the export.

### Ravelry

Optional. Brings in the knitting and crochet patterns from your Ravelry library, only when you press the button. It only reads; it never changes anything on Ravelry.

1. Read the Developer Agreement at [ravelry.com/pro/developer](https://www.ravelry.com/pro/developer) (signed in), and create an app there.
2. Create **Basic Auth – personal account access** credentials. The "read only" kind can't see your library.
3. In Vercel (Production), add `RAVELRY_API_USERNAME` (the access key), `RAVELRY_API_PASSWORD` (the personal key, not the secret key) and `RAVELRY_USERNAME` (your Ravelry username). Redeploy.
4. On **Settings → Sources → Ravelry**, press **Sync Ravelry now** whenever you want to bring in what's new. If it stops partway, press it again; it continues where it left off.

What arrives: each library item becomes a source. Each knitting or crochet pattern in it gets a library entry, keyed by its Ravelry pattern ID, with the details Ravelry states (description, category, sizes, yarn weight, yardage, gauge, needle and hook sizes) and the pattern page's lead photo as its cover. PDFs are linked to the pattern's Ravelry page, never copied. Ravelry gives no price, so prices stay blank. A pattern Ravelry marks free is filed as free, everything else as a purchase. Your own edits always win.

## 8. The Bookshelf

Works as soon as its migration is applied. Two optional extras, set in Vercel (Production), then redeploy:

- `GOOGLE_BOOKS_API_KEY`: a second source for book lookups. Create it in the Google Cloud console with the Books API enabled, and restrict it to that API. Free.
- `ANTHROPIC_API_KEY`: turns on **A closer reading, by Claude** on Insights → Reading fingerprint. It runs only when you press the button, keeps the answer, and stops at `BOOKSHELF_AI_MONTHLY_CAP_USD` a month (2 by default). It sends your ratings, tags and reviews to Anthropic. The model it uses needs an Anthropic account with standard 30-day data retention.

### Syncing your Google Sheet

Keep updating your tracker in Google Sheets, and The Bookshelf reads it once a day (9:30 UTC). It's one way: Homegirl can only view the sheet. The sheet can stay private, shared with one robot account.

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project (or use the one with your Books API key) and enable the **Google Sheets API**. Free.
2. **IAM & Admin → Service Accounts → Create service account**. Give it any name and no roles.
3. Open it: **Keys → Add key → Create new key → JSON**. A file downloads. It's a password: don't commit or share it.
4. In Vercel, add `GOOGLE_SERVICE_ACCOUNT_KEY` (Production, sensitive) with the file's whole contents. The daily run also needs `SUPABASE_SECRET_KEY` and `CRON_SECRET` from section 3. Redeploy, then delete the downloaded file.
5. In The Bookshelf: **More → Import & export → Your Google Sheet**. It shows the robot's address. In Google Sheets, **Share** the tracker with that address as a **Viewer**.
6. Paste the sheet's link, check the columns and the preview, and press **Sync this sheet every day**.

If your books are on pages named for years, every such page is synced, and a new year's page is picked up on its own as long as its columns have the same names. How it decides what to change is in [bookshelf.md](bookshelf.md#the-google-sheet-sync).

### Moving a tracker in once

1. In Google Sheets: **File → Download → Microsoft Excel** (or CSV for one sheet).
2. In The Bookshelf: **More → Import & export**, choose the file, and pick the sheet if there are several.
3. Check what each column is, the rating scale, the date order, and what any unfamiliar status words mean.
4. Look over the preview. Nothing is saved until you press **Import**. Rows that need attention say why.
5. Read the summary. Fix anything it couldn't place and import the file again: rows already in are skipped.
6. Optionally press **Look them up** to fill in covers and other blanks. It never changes your own words, ratings or edits.

## 9. Devices

- **Laptop and phone:** open the Vercel address and sign in once.
- **Raspberry Pi:** see [pi-kiosk.md](pi-kiosk.md).

## Receipt fixtures

When a receipt fails to parse, turn it into a sanitized fixture before anything is committed:

```bash
printf 'Your Name\n123 Your Street\n' > .fixture-redactions   # gitignored
npm run fixture:sanitize -- path/to/raw-receipt.eml shop-slug
```

The script replaces names, addresses, email addresses, order numbers, download links and tracking tokens with placeholders. It refuses to write the fixture if anything secret-looking survives. CI blocks any commit that still contains an email address, token or signed URL.
