// Runs against a local Supabase stack, never production (see projects/data.db.test.ts).
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { PoliteFetcher } from "../enrich/http";
import { createPattern, setManualField, setManualImage } from "./edit";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
).buffer as ArrayBuffer;

describe.skipIf(!enabled)("adding a pattern by hand", () => {
  let owner: SupabaseClient;
  let ownerId: string;
  const run = Date.now().toString(36);
  const base = { name: "Kelly Anorak", designer: "Small Studio", craft: "sewing", category: "Jackets", audience: "adult", productUrl: "" };
  const count = async (table: string) => (await owner.from(table).select("*", { count: "exact", head: true })).count;

  beforeAll(async () => {
    const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const email = `pattern-owner-${run}@example.com`;
    const password = `test-only-${run}-password`;
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error) throw made.error;
    ownerId = made.data.user.id;
    owner = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const { error } = await owner.auth.signInWithPassword({ email, password });
    if (error) throw error;
  });

  it("saves everything typed as the owner's own, with the cover, and nothing else", async () => {
    const id = randomUUID();
    const input = { ...base, id, productUrl: "https://example.com/kelly", cover: { bytes: PNG, type: "image/png" } };
    expect(await createPattern(owner, ownerId, input)).toEqual({ ok: true, id, warning: undefined });
    // The same form sent twice makes one pattern.
    expect(await createPattern(owner, ownerId, input)).toMatchObject({ ok: true, id });

    const { data } = await owner
      .from("patterns")
      .select("name, craft, category, audience, product_url, size_range, designers(name), field_values(field, origin), assets(role)")
      .single();
    expect(data).toMatchObject({
      name: "Kelly Anorak",
      craft: "sewing",
      category: "Jackets",
      audience: "adult",
      product_url: "https://example.com/kelly",
      size_range: null,
      designers: { name: "Small Studio" },
      assets: [{ role: "cover" }],
    });
    const values = data!.field_values as { field: string; origin: string }[];
    expect(values.map((v) => v.field).sort()).toEqual(["audience", "category", "cover", "craft", "designer", "name", "product_url"]);
    expect(new Set(values.map((v) => v.origin))).toEqual(new Set(["manual"]));

    for (const table of ["projects", "commitments", "commitment_windows", "acquisitions"]) expect(await count(table)).toBe(0);
  });

  it("points to the pattern that's already there instead of adding a second", async () => {
    const again = await createPattern(owner, ownerId, { ...base, id: randomUUID(), name: "kelly  anorak", designer: "small studio" });
    expect(again).toMatchObject({ ok: false, existingId: expect.any(String) });
    expect(await count("patterns")).toBe(1);
    expect(await count("designers")).toBe(1);
  });

  it("checks what's typed before saving anything", async () => {
    const id = randomUUID();
    expect(await createPattern(owner, ownerId, { ...base, id, name: " " })).toMatchObject({ ok: false });
    expect(await createPattern(owner, ownerId, { ...base, id, name: "New", designer: "" })).toMatchObject({ ok: false });
    expect(await createPattern(owner, ownerId, { ...base, id, name: "New", productUrl: "javascript:alert(1)" })).toMatchObject({ ok: false });
    const text = { bytes: new TextEncoder().encode("hi").buffer as ArrayBuffer, type: "text/plain" };
    expect(await createPattern(owner, ownerId, { ...base, id, name: "New", designer: "Brand New", cover: text })).toMatchObject({ ok: false });
    expect(await count("patterns")).toBe(1);
    expect(await count("designers")).toBe(1);
  });

  it("still saves the pattern when its page can't be read", async () => {
    const broken = { get: async () => Promise.reject(new Error("offline")) } as unknown as PoliteFetcher;
    const id = randomUUID();
    const input = { ...base, id, name: "Offline Dress", productUrl: "https://helensclosetpatterns.com/products/offline" };
    expect(await createPattern(owner, ownerId, input, broken)).toMatchObject({ ok: true, id });
  });

  it("can be edited afterwards, field by field", async () => {
    const id = randomUUID();
    await createPattern(owner, ownerId, { ...base, id, name: "First Name" });
    expect(await setManualField(owner, ownerId, id, "name", "Second Name")).toEqual({ ok: true });
    expect(await setManualField(owner, ownerId, id, "designer", "Other Studio")).toEqual({ ok: true });
    expect(await setManualField(owner, ownerId, id, "category", "")).toEqual({ ok: true });
    expect(await setManualImage(owner, ownerId, id, "cover", { kind: "file", bytes: PNG, type: "image/png" })).toMatchObject({ ok: true });
    const { data } = await owner.from("patterns").select("name, category, designers(name), assets(role)").eq("id", id).single();
    expect(data).toMatchObject({ name: "Second Name", category: null, designers: { name: "Other Studio" }, assets: [{ role: "cover" }] });
  });
});
