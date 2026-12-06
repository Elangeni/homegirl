// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/ravelry
// Ravelry and the image host are replaced by a stand-in that answers from a table and counts calls.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { PoliteFetcher } from "../enrich/http";
import { RavelryClient } from "./client";
import { syncRavelry } from "./sync";
import type { RavelryPattern, Volume } from "./types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

describe.skipIf(!enabled)("Ravelry sync against Postgres", () => {
  let db: SupabaseClient;
  let ownerId: string;
  const run = Date.now().toString(36);

  const patterns: Record<number, RavelryPattern> = {
    101: {
      id: 101,
      name: `Example Cardigan ${run}`,
      permalink: `example-cardigan-${run}`,
      craft: { name: "Knitting" },
      pattern_author: { name: `Example Knits ${run}` },
      notes: "A cozy cardigan.",
      yarn_weight: { name: "DK" },
      photos: [{ sort_order: 1, medium2_url: `https://images.example.com/${run}/cardigan.png` }],
    },
    202: {
      id: 202,
      name: `Example Bunny ${run}`,
      permalink: `example-bunny-${run}`,
      free: true,
      craft: { name: "Crochet" },
      pattern_author: { name: `Example Hooks ${run}` },
      notes: "A small bunny.",
    },
    303: {
      id: 303,
      name: `Example Shawl ${run}`,
      permalink: `example-shawl-${run}`,
      craft: { name: "Knitting" },
      pattern_author: { name: `Example Knits ${run}` },
      notes: "Ravelry's description.",
    },
  };
  const library: Record<string, Volume[]> = {
    pdf: [{ id: 1, title: `Example Cardigan ${run}`, pattern_id: 101, created_at: "2026/12/01 09:00:00 -0800", has_downloads: true }],
    book: [{ id: 2, title: `Example Book ${run}`, pattern_source_id: 55 }],
    pattern: [],
    booklet: [],
    magazine: [],
  };
  const sourcePatterns: Record<number, number[]> = { 55: [101, 202], 66: [303] };
  const calls: string[] = [];

  const fakeFetch = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    calls.push(u.pathname);
    if (u.host === "images.example.com") {
      return u.pathname === "/robots.txt"
        ? new Response("", { status: 404 })
        : new Response(PNG, { headers: { "content-type": "image/png" } });
    }
    if (u.pathname.endsWith("/library/search.json")) {
      return Response.json({ volumes: library[u.searchParams.get("type")!] ?? [], paginator: { page: 1, page_count: 1 } });
    }
    const source = u.pathname.match(/^\/pattern_sources\/(\d+)\/patterns\.json$/);
    if (source) {
      return Response.json({ patterns: (sourcePatterns[Number(source[1])] ?? []).map((id) => ({ id })), paginator: { page: 1, page_count: 1 } });
    }
    if (u.pathname === "/patterns.json") {
      const ids = u.searchParams.get("ids")!.split(" ").map(Number);
      return Response.json({ patterns: Object.fromEntries(ids.filter((id) => patterns[id]).map((id) => [id, patterns[id]])) });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const options = (budgetMs = 30_000) => ({
    client: new RavelryClient({ accessKey: "a", personalKey: "p", username: "someone" }, fakeFetch, 0),
    imageFetcher: new PoliteFetcher(fakeFetch, 0),
    budgetMs,
  });

  const count = async (table: string) =>
    (await db.from(table).select("id", { count: "exact", head: true }).eq("owner_id", ownerId)).count;

  beforeAll(async () => {
    db = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const made = await db.auth.admin.createUser({ email: `ravelry-${run}@example.com`, password: `test-only-${run}-password`, email_confirm: true });
    if (made.error) throw made.error;
    ownerId = made.data.user.id;
  });

  it("waits when out of time, without filing anything", async () => {
    const summary = await syncRavelry(db, ownerId, options(-1));
    expect(summary).toMatchObject({ libraryItems: 2, processed: 0, remaining: 2 });
    expect(await count("sources")).toBe(0);
  });

  it("files the library: a pattern bought before by email is matched, not duplicated", async () => {
    // The cardigan is already in the library from a receipt, without a Ravelry ID.
    const { data: designer } = await db.from("designers").insert({ owner_id: ownerId, name: `Example Knits ${run}`, crafts: ["knitting"] }).select("id").single();
    await db.from("patterns").insert({ owner_id: ownerId, designer_id: designer!.id, name: `Example Cardigan ${run}`, craft: "knitting" });

    const summary = await syncRavelry(db, ownerId, options());
    expect(summary).toMatchObject({ libraryItems: 2, processed: 2, remaining: 0, newPatterns: 1, covers: 1 });

    const { data: rows } = await db.from("patterns").select("name, craft, ravelry_pattern_id, description, yarn_weight, product_url").eq("owner_id", ownerId).order("ravelry_pattern_id");
    expect(rows).toEqual([
      {
        name: `Example Cardigan ${run}`,
        craft: "knitting",
        ravelry_pattern_id: 101,
        description: "A cozy cardigan.",
        yarn_weight: "DK",
        product_url: `https://www.ravelry.com/patterns/library/example-cardigan-${run}`,
      },
      {
        name: `Example Bunny ${run}`,
        craft: "crochet",
        ravelry_pattern_id: 202,
        description: "A small bunny.",
        yarn_weight: null,
        product_url: `https://www.ravelry.com/patterns/library/example-bunny-${run}`,
      },
    ]);
    // Cardigan: from the PDF and from the book. Bunny: from the book.
    expect(await count("acquisitions")).toBe(3);
    const { data: copies } = await db.from("copies").select("format").eq("owner_id", ownerId);
    expect(copies).toEqual([{ format: "pdf" }]);
    const { data: links } = await db.from("resources").select("kind, location").eq("owner_id", ownerId);
    expect(links).toEqual([{ kind: "pattern_pdf", location: `https://www.ravelry.com/patterns/library/example-cardigan-${run}` }]);
    const { data: assets } = await db.from("assets").select("role, source_url").eq("owner_id", ownerId);
    expect(assets).toEqual([{ role: "cover", source_url: `https://images.example.com/${run}/cardigan.png` }]);
  });

  it("does nothing more on the next run", async () => {
    calls.length = 0;
    const summary = await syncRavelry(db, ownerId, options());
    expect(summary).toMatchObject({ processed: 0, remaining: 0, newPatterns: 0 });
    expect(calls.filter((c) => c === "/patterns.json")).toHaveLength(0);
    expect(await count("acquisitions")).toBe(3);
  });

  it("files a new item, and never overwrites a value set by hand", async () => {
    // The owner has edited the cardigan's description; a magazine added later brings the cardigan again.
    const { data: cardigan } = await db.from("patterns").select("id").eq("owner_id", ownerId).eq("ravelry_pattern_id", 101).single();
    await db.from("patterns").update({ description: "My own notes." }).eq("id", cardigan!.id);
    await db.from("field_values").upsert({ owner_id: ownerId, pattern_id: cardigan!.id, field: "description", origin: "manual" }, { onConflict: "pattern_id,field" });

    library.magazine = [{ id: 3, title: `Example Magazine ${run}`, pattern_source_id: 66 }];
    sourcePatterns[66] = [303, 101];
    patterns[101] = { ...patterns[101], notes: "Ravelry's newer description." };

    const summary = await syncRavelry(db, ownerId, options());
    expect(summary).toMatchObject({ libraryItems: 3, processed: 1, newPatterns: 1 });
    const { data } = await db.from("patterns").select("description").eq("id", cardigan!.id).single();
    expect(data!.description).toBe("My own notes.");
    expect(await count("patterns")).toBe(3);
  });
});
