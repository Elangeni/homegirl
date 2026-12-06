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

   `vercel.json` schedules `/api/cron/nightly` daily at 10:00 UTC. It processes any queued intake emails, then runs a batch of enrichment, and records the run in `nightly_runs`. Without these two variables the job refuses to run, and enrichment only happens when you press **Look up details** on Sources.
4. Every merge to `main` deploys. Pull requests get preview deployments.

## 4. After pulling new migrations

New tables arrive as migrations in `supabase/migrations/`. Apply them before (or right after) deploying the code that uses them:

```bash
supabase db push
```

This is additive: it creates the enrichment run log, browsing preferences, Project Studio tables and the live intake pieces (the `nightly_runs` log and a private `inbound-email` bucket), and changes no existing rows.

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

## 7. Live intake (Resend + Gmail filter)

Receipts reach Homegirl by a Gmail filter that forwards them to a Resend receiving address. Resend calls a signed webhook, and the app reads the email, files the patterns and keeps the receipt privately. The nightly run catches anything the webhook missed.

1. **Resend account.** Sign up at [resend.com](https://resend.com) and stay on the free plan. Under **Receiving**, note your receiving address. Use an address on Resend's managed domain; a custom domain is out of scope for V1. Check that receiving is included in the plan you're on before relying on it.
2. **API key.** Go to **Resend → API Keys** and create a key. Put it in Vercel as `RESEND_API_KEY` (Production).
3. **Webhook.** Go to **Resend → Webhooks → Add webhook** and fill it in:
   - URL: `https://<your-vercel-address>/api/inbound/resend`
   - Event: `email.received`

   Copy its signing secret into Vercel as `RESEND_WEBHOOK_SECRET`. The route rejects anything unsigned, wrongly signed, or more than five minutes old.
4. **Address.** Put the receiving address into Vercel as `HOMEGIRL_INBOUND_ADDRESS`, so Sources can show it. Redeploy.
5. **Gmail forwarding.** In Gmail, go to **Settings → Forwarding and POP/IMAP → Add a forwarding address** and enter the receiving address. Gmail sends a confirmation to that address. Homegirl reads it, and **Settings → Sources → Live intake** shows the confirmation link and code. Confirm it.
6. **Gmail filter.** It catches pattern purchases by their wording rather than by shop, so new sellers need no setup. Create it with:
   - **Has the words:** `(pattern OR patterns OR ravelry OR "pdf download" OR "digital download") (order OR receipt OR purchase OR invoice)`
   - **Doesn't have:** `shipped OR delivered OR "out for delivery" OR tracking`
   - Action: **Forward it to** the receiving address.

   Only filtered mail is forwarded; nothing else leaves Gmail. A few ordinary receipts will slip through (a shirt with a "Pattern: Floral" option, say). Homegirl files those as orders in Deliveries and keeps them out of the library.
   **Order emails filter (Deliveries).** Add it only once the Deliveries PR is merged and deployed. Before then, intake drops receipts that aren't pattern purchases. Create a second filter with:
   - **Has the words:** `subject:(order OR shipped OR shipping OR "out for delivery" OR delivered OR "on its way" OR "on the way" OR arriving) -from:informeddelivery.usps.com -category:promotions`
   - Action: **Forward it to** the same receiving address. Leave "Skip the Inbox" off.

   Order confirmations become orders in Deliveries. Shipping, delivery and cancellation emails are kept, unread, for delivery tracking, which arrives in a later release. An email both filters catch is handled once. Emails that aren't purchases at all are deleted and only counted ("Ignored").
7. **Claude Haiku reader (optional, paid).** Receipts from shops whose layout Homegirl doesn't recognize are read by Claude Haiku, which also decides whether an email is a purchase at all. Without it, such receipts wait under Unreadable.
   - Sign in at [console.anthropic.com](https://console.anthropic.com) (separate from claude.ai) and add a little prepaid credit. You can also set a spend limit there.
   - Create an API key and add it in Vercel as `ANTHROPIC_API_KEY` (Production), then redeploy. Emails that were waiting are read on the next nightly run.
   - Homegirl stops calling it once the month's spend reaches `HOMEGIRL_MODEL_MONTHLY_CAP_USD` (default US$1). A receipt costs well under a tenth of a cent. Each email is read at most once, and its reading is kept in `model_readings`.
   - Whatever Haiku answers is checked against the email: an item, seller or order number that isn't in the email is dropped, never filled in.
8. **Failure alert (optional).** If the nightly run fails two nights in a row, Homegirl emails the account owner once. Without `HOMEGIRL_ALERT_FROM` set to a sender on a domain you've verified in Resend, Resend only delivers to the email address of your Resend account.

**When a receipt can't be read,** it is listed under **Unreadable emails** on Sources (sender, subject and date only). Nothing is guessed. To teach Homegirl that layout:
- Download the email (`.eml`) from Gmail.
- Sanitize it into a fixture (see "Receipt fixtures" below).
- Copy its HTML part into the JSON shape the parser tests read (see `fixtures/receipts/shopify/synthetic-default-template.json`). Turning `.eml` into JSON automatically isn't built yet.
- Add a parser and a test that reads the fixture.
- Raise `PARSER_VERSION` in `src/lib/intake/parsers/index.ts`.

The next nightly run then re-reads every unreadable email.

### Email history (Google Takeout)

Brings in patterns bought before live intake was set up.

1. Apply the migration `20261210000000_takeout_upload.sql` with `supabase db push`. It lets you, signed in, add emails to your own private folder.
2. In Gmail, put your past pattern receipts under one label. The easiest way is to search with the filter's words (step 6), select all results and apply a label such as "Pattern receipts".
3. At [takeout.google.com](https://takeout.google.com), deselect all, then select **Mail** and choose only that label. Export, then download and unzip the archive. The mailbox is an `.mbox` file.
4. On **Settings → Sources → Email history**, choose the file and press **Import history**. Your browser reads it and sends only emails that look like pattern purchases. Untick the box to send every email in the file.
5. The emails show as **Waiting** under Live intake. They're read a batch each night by the same readers as new receipts, including Claude Haiku within its monthly cap. A few hundred emails take a few nights.

Uploading the same file twice changes nothing. An email that was also forwarded stays a single source.

### Ravelry

The nightly run reads your Ravelry library, so knitting and crochet patterns bought or added there arrive without an email. It only reads; it never changes anything on Ravelry.

1. Read the Developer Agreement at [ravelry.com/pro/developer](https://www.ravelry.com/pro/developer) (signed in), and create an app there.
2. Create **Basic Auth – personal account access** credentials. The "read only" kind can't see your library.
3. In Vercel (Production), add `RAVELRY_API_USERNAME` (the access key), `RAVELRY_API_PASSWORD` (the personal key, not the secret key) and `RAVELRY_USERNAME` (your Ravelry username). Redeploy.
4. On **Settings → Sources → Ravelry**, press **Sync Ravelry now** for the first full sync, or let the nightly runs work through it. A large library takes a few nights; each run continues where the last one stopped.

What arrives: each library item becomes a source. Each knitting or crochet pattern in it gets a library entry, keyed by its Ravelry pattern ID, with the details Ravelry states (description, category, sizes, yarn weight, yardage, gauge, needle and hook sizes) and the pattern page's lead photo as its cover. PDFs are linked to the pattern's Ravelry page, never copied. Ravelry gives no price, so prices stay blank. A pattern Ravelry marks free is filed as free, everything else as a purchase. Your own edits always win.

## 8. Devices

- **Laptop and phone:** open the Vercel address and sign in once.
- **Raspberry Pi:** see [pi-kiosk.md](pi-kiosk.md).

## Receipt fixtures

When a receipt fails to parse, turn it into a sanitized fixture before anything is committed:

```bash
printf 'Your Name\n123 Your Street\n' > .fixture-redactions   # gitignored
npm run fixture:sanitize -- path/to/raw-receipt.eml shop-slug
```

The script replaces names, addresses, email addresses, order numbers, download links and tracking tokens with placeholders. It refuses to write the fixture if anything secret-looking survives. CI blocks any commit that still contains an email address, token or signed URL.
