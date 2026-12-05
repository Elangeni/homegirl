// Blocks commits that contain email addresses, tokens, keys or signed URLs.
// Scans every file git tracks (or would track), so it runs the same in CI and locally.
//
//   node scripts/check-secrets.ts
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { findSecrets } from "../src/lib/fixtures/sanitize.ts";

const SKIP = [/^package-lock\.json$/, /\.(png|jpe?g|gif|webp|ico|ttf|woff2?|pdf|zip)$/i];

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !SKIP.some((re) => re.test(f)));

let count = 0;
for (const file of files) {
  let text: string;
  try {
    if (statSync(file).size > 2_000_000) continue;
    text = readFileSync(file, "utf8");
  } catch {
    continue; // deleted in the working tree
  }
  for (const finding of findSecrets(text)) {
    count++;
    // Never echo the secret itself into CI logs.
    console.error(`${file}:${finding.line}: ${finding.kind}`);
  }
}

if (count > 0) {
  console.error(`\n${count} secret-looking value(s) found. Remove them, or sanitize the fixture first.`);
  process.exit(1);
}
console.log(`No secrets found in ${files.length} files.`);
