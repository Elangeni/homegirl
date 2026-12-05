# Receipt fixtures

Every receipt layout Homegirl can read is proved by a fixture here, and every receipt it fails to read becomes one, after sanitizing (see `docs/setup.md`, "Receipt fixtures"). Fixing a layout means adding its fixture and making the parser test pass.

Files are JSON in the shape the pipeline stores (`InboundMessage` in `src/lib/intake/message.ts`), one folder per parser. Files named `synthetic-*` were written by hand to match a template, not copied from real mail.
