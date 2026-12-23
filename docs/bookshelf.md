# The Bookshelf

A personal reading app inside Homegirl, at `/bookshelf`. This page is its plan, its definitions and its progress, so a later session can pick up from here.

## Progress

| Stage | State |
| --- | --- |
| App switcher, app registry, theme | Done |
| Database, security, covers bucket | Done (applied locally only; production needs `supabase db push`) |
| Library, adding, reading history, DNF | Done |
| To read, series | Done |
| Borrowing, subscriptions, book clubs | Done |
| Import and export | Done, tested with made-up files. **The owner's real tracker hasn't been seen** |
| Insights, fingerprint, Claude's closer reading | Done. **The Claude call hasn't been made with a real key** |
| Judge a book by its cover | Done |
| Polish, phone and tablet, tests | Done |

## Where things are

- `supabase/migrations/20261222100000_bookshelf.sql`: tables, functions, row-level security, `book-covers` bucket.
- `src/lib/bookshelf/`: all logic. `model` (types, dates, matching), `data` (reads), `write` (validated writes), `browse`, `series`, `subscriptions`, `insights`, `fingerprint`, `synthesis` (Claude), `providers` (lookups), `enrich`, `discovery`, `suggestions`, `import/`, `export`, `server` (the signed-in client; everything goes through it).
- `src/app/bookshelf/`: pages, `actions.ts`, shared pieces in `_ui/`. The stars, sheet, confirm button and `useAct` are in `src/ui/`, shared with the Pattern Library and Project Studio.
- `src/app/_components/destinations.ts`: the list of Homegirl apps. The home screen and the switcher both read it, so a new app is one entry plus its own folder.
- `[data-app="bookshelf"]` in `src/ui/tokens.css`: the app's colors and type, over Homegirl's tokens.

## Decisions

- **A book, a reading and a copy are three things.** Status, dates, rating and review belong to a reading, so a reread never overwrites one. Being on the to-read list, owning and borrowing are separate records. A book has at most one open reading.
- **Dates can be partial** (`2024`, `2024-03`), because old reading history often is.
- **The owner's edits win.** `books.manual_fields` lists what was set by hand, blanks included; a refresh skips those and never touches a title, author or anything personal.
- **Lookups:** Open Library (no key, no cost). Google Books joins in only with `GOOGLE_BOOKS_API_KEY`. Series order and release dates come from Wikidata, offered one by one to accept. Answers are cached, requests are spaced out, and an outage leaves manual entry working.
- **Nothing runs on its own.** No nightly job, no email, no notifications. Claude is only asked when the button is pressed.
- **No goals, streaks, XP or deadlines for reading.** The only dates shown are the library's and the clubs'.
- **Book Counter stays separate.** It's still the tally the owner asked for and isn't fed by The Bookshelf.

## How the numbers work

The rules are written once, at the top of `src/lib/bookshelf/insights.ts`, and explained on the Insights page.

- The unit is a reading; a reread counts again.
- Finished and put-down readings count in the period they ended, started ones in the period they started. A partial date counts only if all of it falls inside.
- Completion = finished ÷ (finished + put down). Open books don't count.
- Missing ratings are left out, never zero. "Highest rated" needs 3 ratings.
- A reading counts once in each of its genres.
- Fingerprint patterns need 3 ratings to be mentioned, 6 and a half-star difference to be called strong.
- A series is *completed* only if it's marked complete and every main installment is read; otherwise it's *caught up*.
- Subscription cost adds up each charge at the price in effect that day. A promotion can cover several months for one charge.

## Import

`import/plan.ts` turns rows into a plan, with no database; `import/run.ts` saves it. Each row has a key made from its title, author and dates, so running a file again skips what's in. Every original cell is kept in `book_import_rows`, imported or not. Rows that can't be placed are listed, not guessed.

## Working on it

```bash
npx vitest run src/lib/bookshelf
HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/bookshelf
node --env-file=.env.local scripts/bookshelf-demo.ts
```

The second needs local Supabase. The third fills a separate made-up reader on localhost and refuses to run anywhere else.

Next.js keeps visited pages mounted but hidden. So a form that gets saved and left goes inside `Fresh` (`_ui/Fresh.tsx`), or it comes back holding the last record, and ids in a form come from `useId`, never a fixed name.

A plain list that both server and client code need goes in `model.ts`: a server page can't read a value exported from a `"use client"` file.

## Known limits

- The whole shelf is read for each page and filtered on the server. Comfortable for a few thousand books; past that, move filtering into SQL.
- Genres come from Open Library's subjects through fixed rules (`subjects.ts`), so they're sometimes broad. Edits stick.
- Wikidata is patchy for newer series.
- Blind discovery shows whatever covers Open Library has, which now and then is a poor scan.
