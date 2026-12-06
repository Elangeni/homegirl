// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/books
// As the signed-in owner, so row-level security applies.
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

describe.skipIf(!enabled)("book tallies against Postgres", () => {
  let owner: SupabaseClient;
  let other: SupabaseClient;
  let ownerId: string;
  const run = Date.now().toString(36);

  async function signIn(name: string) {
    const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const email = `${name}-${run}@example.com`;
    const password = `test-only-${run}-password`;
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error) throw made.error;
    const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    return { client, id: made.data.user.id };
  }

  const count = async (year: number) =>
    (await owner.from("book_tallies").select("id", { count: "exact", head: true }).eq("year", year)).count;

  beforeAll(async () => {
    ({ client: owner, id: ownerId } = await signIn("reader"));
    ({ client: other } = await signIn("someone-else"));
  });

  it("counts a press once, even if the request repeats", async () => {
    const id = randomUUID();
    for (let i = 0; i < 2; i++) {
      const { error } = await owner.from("book_tallies").upsert({ id, owner_id: ownerId, year: 2026 }, { onConflict: "id", ignoreDuplicates: true });
      expect(error).toBeNull();
    }
    expect(await count(2026)).toBe(1);
  });

  it("starts each year at zero and keeps earlier totals", async () => {
    await owner.from("book_tallies").insert([
      { id: randomUUID(), owner_id: ownerId, year: 2025 },
      { id: randomUUID(), owner_id: ownerId, year: 2025 },
    ]);
    expect(await count(2027)).toBe(0);
    expect(await count(2025)).toBe(2);
    expect(await count(2026)).toBe(1);
  });

  it("undoes one press by its id", async () => {
    const id = randomUUID();
    await owner.from("book_tallies").insert({ id, owner_id: ownerId, year: 2026 });
    expect(await count(2026)).toBe(2);
    await owner.from("book_tallies").delete().eq("id", id);
    expect(await count(2026)).toBe(1);
  });

  it("keeps each person's tally to themselves", async () => {
    const { count: seen } = await other.from("book_tallies").select("id", { count: "exact", head: true });
    expect(seen).toBe(0);
    const { error } = await other.from("book_tallies").insert({ id: randomUUID(), owner_id: ownerId, year: 2026 });
    expect(error).not.toBeNull();
    expect(await count(2026)).toBe(1);
  });

  it("refuses a year outside the sensible range", async () => {
    const { error } = await owner.from("book_tallies").insert({ id: randomUUID(), owner_id: ownerId, year: 1066 });
    expect(error).not.toBeNull();
  });
});
