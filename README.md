# Homegirl

A personal operating system that keeps an organized, continuously updated record of the things I own, make, plan and manage — with minimal intervention from me.

**V1:** the Homegirl shell plus one app, **Pattern Library**, for sewing, knitting and crochet patterns. Add a pattern when you buy it, with its link, cover and designer; missing covers and details are looked up overnight.

**Since then:** Project Studio, the Whimsy Shop, Book Counter and [The Bookshelf](docs/bookshelf.md), a home for reading. The **Apps** button in the header moves between them.

- Spec: [Homegirl V1 Spec: Shell and Pattern Library](https://claude.ai/artifact/WFuRrDAyUhMca87pqL2Rwf)
- Agent guide and principles: [CLAUDE.md](CLAUDE.md)

## Status

Milestone 1, **Foundation**, is built:

- A Next.js shell with single-user Supabase sign-in. Every page and API route requires a session.
- An app launcher with Pattern Library, plus Sources, Review imports, Settings & account and Data export as placeholders.
- A Postgres schema for the pattern library with deterministic unique keys and owner-only row-level security.
- A fixture sanitizer, plus secret scanning and build checks in CI.
- A Raspberry Pi kiosk script.

To connect your accounts, follow [docs/setup.md](docs/setup.md). For the Pi, see [docs/pi-kiosk.md](docs/pi-kiosk.md).

Milestone 2, **Import the seed catalog**, is built: upload the CSV on Sources. Each row is kept as a source; patterns, designers, acquisitions and copies are created with keyed upserts, so importing the same file again changes nothing. Bundles with unknown contents and truncated titles wait in Review imports.

Milestone 3, **Enrich the backfill**, is in progress. On Sources, **Find covers and details** looks patterns up on the Big 4 catalog (by pattern number) and designers’ own sites, filling blank fields and saving covers privately. Shops that refuse automated requests are reported, not worked around.

## Develop

```bash
cp .env.example .env.local
npm install
npm run dev
```
