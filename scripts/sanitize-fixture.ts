// Turns a receipt that failed to parse into a committable test fixture.
//
//   node scripts/sanitize-fixture.ts <raw receipt file> <shop-slug>
//
// Writes fixtures/receipts/<shop-slug>/<timestamp>.eml and refuses if anything
// secret-looking survives. Personal strings (your name, address lines) come from
// HOMEGIRL_REDACT (comma or newline separated) and/or a gitignored
// .fixture-redactions file, one value per line.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findSecrets, sanitizeFixture } from "../src/lib/fixtures/sanitize.ts";

const [input, slug] = process.argv.slice(2);
if (!input || !slug || !/^[a-z0-9-]+$/.test(slug)) {
  console.error("Usage: node scripts/sanitize-fixture.ts <raw receipt file> <shop-slug (a-z, 0-9, -)>");
  process.exit(2);
}

const personal = [
  ...(process.env.HOMEGIRL_REDACT ?? "").split(/[,\n]/),
  ...(existsSync(".fixture-redactions") ? readFileSync(".fixture-redactions", "utf8").split("\n") : []),
].filter((s) => s.trim() && !s.trim().startsWith("#"));

if (personal.length === 0) {
  console.error("Add your name and address lines to .fixture-redactions (or HOMEGIRL_REDACT) first.");
  process.exit(2);
}

const sanitized = sanitizeFixture(readFileSync(input, "utf8"), { personal });
const leftovers = findSecrets(sanitized);
if (leftovers.length > 0) {
  console.error("Refusing to write: secret-looking values remain after sanitizing:");
  for (const f of leftovers) console.error(`  line ${f.line}: ${f.kind}`);
  process.exit(1);
}

const dir = join("fixtures", "receipts", slug);
mkdirSync(dir, { recursive: true });
const out = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.eml`);
writeFileSync(out, sanitized);
console.log(`Wrote ${out}. Read it once before committing.`);
