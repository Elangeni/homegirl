// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/projects
// Skipped otherwise, so CI and plain `npm test` don't need a database.
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { addToWindow, createWindow, listLedger, listWindows, readBalance, removeCommitment } from "./commitments";
import { createProject, listProjects, setArchived, updateProject } from "./data";
import { createReward, listRewards, listTiers, redeemReward, undoRedemption, updateTier } from "./rewards";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

describe.skipIf(!enabled)("Project Studio, windows and XP against Postgres with row-level security", () => {
  let owner: SupabaseClient;
  let ownerId: string;
  let stranger: SupabaseClient;
  const run = Date.now().toString(36);
  const ids: Record<string, string> = {};

  async function signedIn(email: string) {
    const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
    const password = `test-only-${run}-password`;
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error) throw made.error;
    const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return { client, id: data.user.id };
  }

  const balance = () => readBalance(owner, ownerId);

  beforeAll(async () => {
    const a = await signedIn(`xp-owner-${run}@example.com`);
    owner = a.client;
    ownerId = a.id;
    stranger = (await signedIn(`stranger-${run}@example.com`)).client;
    for (const [key, name, status] of [
      ["jacket", "Jacket", "planned"],
      ["socks", "Socks", "in_progress"],
      ["tote", "Old tote", "completed"],
    ] as const) {
      const made = await createProject(owner, ownerId, { name, craft: "sewing", status });
      ids[key] = made.ok ? made.value! : "";
    }
  });

  it("starts a window once, and never counts finished work unless asked", async () => {
    const id = randomUUID();
    const refused = await createWindow(owner, { id, name: "Winter", bonus: "50", items: [{ projectId: ids.tote, xp: 10 }], includeFinished: false });
    expect(refused).toMatchObject({ ok: false });
    expect(await listWindows(owner)).toEqual([]);

    const items = [
      { projectId: ids.jacket, xp: 20 },
      { projectId: ids.socks, xp: 10 },
    ];
    expect(await createWindow(owner, { id, name: "Winter", bonus: "50", items, includeFinished: false })).toEqual({ ok: true, value: id });
    expect(await createWindow(owner, { id, name: "Winter", bonus: "50", items, includeFinished: false })).toEqual({ ok: true, value: id });
    expect(await createWindow(owner, { id: randomUUID(), name: "Another", bonus: "50", items, includeFinished: false })).toMatchObject({
      ok: false,
      error: "Finish your current window before starting a new one.",
    });
    const [w] = await listWindows(owner);
    expect(w.summary).toMatchObject({ total: 2, fulfilled: 0, available: 80 });
    expect(await balance()).toBe(0);
    ids.window = id;
  });

  it("awards XP once per completion, and reverses it on reopening", async () => {
    await updateProject(owner, ids.jacket, { status: "completed" });
    await updateProject(owner, ids.jacket, { status: "completed" });
    expect(await balance()).toBe(20);
    await updateProject(owner, ids.jacket, { status: "in_progress" });
    expect(await balance()).toBe(0);
    await updateProject(owner, ids.jacket, { status: "completed" });
    expect(await balance()).toBe(20);
  });

  it("completes the window and pays its bonus when every commitment is done", async () => {
    await updateProject(owner, ids.socks, { status: "completed" });
    expect(await balance()).toBe(80);
    const [w] = await listWindows(owner);
    expect(w.completedAt).not.toBeNull();
    expect(w.summary).toMatchObject({ fulfilled: 2, earned: 80, complete: true });
    expect(await addToWindow(owner, ids.window, [{ projectId: ids.tote, xp: 10 }], true)).toMatchObject({ ok: false });
  });

  it("keeps XP when a completed project is archived", async () => {
    await setArchived(owner, ids.socks, true);
    expect(await balance()).toBe(80);
  });

  it("redeems a reward once, never below zero, and can undo it", async () => {
    const tiers = await listTiers(owner);
    expect(tiers.map((t) => [t.key, t.xpCost])).toEqual([
      ["little", 30],
      ["lovely", 60],
      ["special", 100],
      ["luxury", 200],
      ["grand", 400],
    ]);
    const tier = (key: string) => tiers.find((t) => t.key === key)!.id;
    expect(await createReward(owner, ownerId, { title: "No tier" })).toMatchObject({ ok: false, error: "Choose a reward tier." });
    const big = (await createReward(owner, ownerId, { title: "Embosser", tierId: tier("lovely"), linkUrl: "https://example.com/e" })) as { value: string };
    const huge = (await createReward(owner, ownerId, { title: "Loom", tierId: tier("grand") })) as { value: string };
    ids.lovely = tier("lovely");
    const redemption = randomUUID();
    expect(await redeemReward(owner, redemption, big.value!)).toEqual({ ok: true });
    expect(await redeemReward(owner, redemption, big.value!)).toEqual({ ok: true });
    expect(await balance()).toBe(20);
    expect(await redeemReward(owner, randomUUID(), big.value!)).toMatchObject({ ok: false });
    expect(await redeemReward(owner, randomUUID(), huge.value!)).toEqual({ ok: false, error: "Not enough XP for that yet." });

    // Reopening a project whose XP was spent would go below zero, so it's refused.
    expect(await updateProject(owner, ids.jacket, { status: "planned" })).toMatchObject({ ok: false });
    expect((await listProjects(owner)).find((p) => p.id === ids.jacket)?.status).toBe("completed");

    const shop = await listRewards(owner);
    expect(shop.redeemed.map((r) => r.title)).toEqual(["Embosser"]);

    // Repricing a tier moves the shelf, never what was redeemed or the ledger.
    const shelfMate = (await createReward(owner, ownerId, { title: "Wax seal kit", tierId: ids.lovely })) as { value: string };
    const ledgerBefore = await listLedger(owner);
    expect(await updateTier(owner, ids.lovely, { name: "Lovely Treat", xpCost: "75" })).toEqual({ ok: true });
    const repriced = await listRewards(owner);
    expect(repriced.available.find((r) => r.id === shelfMate.value)?.xpCost).toBe(75);
    expect(repriced.redeemed[0].xpCost).toBe(60);
    expect(repriced.redeemed[0].redemption?.xpCost).toBe(60);
    expect(await listLedger(owner)).toEqual(ledgerBefore);
    expect(await balance()).toBe(20);
    const direct = await owner.from("rewards").update({ xp_cost: 1 }).eq("id", shelfMate.value);
    expect(direct.error).not.toBeNull();
    expect(await undoRedemption(owner, redemption)).toEqual({ ok: true });
    expect(await undoRedemption(owner, redemption)).toEqual({ ok: true });
    expect(await balance()).toBe(80);
    // Back on the shelf at its tier's current price.
    expect((await listRewards(owner)).available.find((r) => r.title === "Embosser")?.xpCost).toBe(75);
    expect((await listLedger(owner)).map((e) => e.kind)).toContain("refund");
  });

  it("removes only unfinished commitments", async () => {
    const id = randomUUID();
    const scarf = (await createProject(owner, ownerId, { name: "Scarf", craft: "knitting" })) as { value: string };
    expect(await createWindow(owner, { id, name: null, bonus: "0", items: [{ projectId: scarf.value!, xp: 10 }], includeFinished: false })).toMatchObject({ ok: true });
    const w = (await listWindows(owner)).find((x) => x.id === id)!;
    expect(await removeCommitment(owner, w.commitments[0].id)).toEqual({ ok: true });
  });

  it("lets nobody write the ledger directly, and shows another account nothing", async () => {
    const cheat = await owner.from("xp_entries").insert({ kind: "correction", amount: 1000, label: "cheat" });
    expect(cheat.error).not.toBeNull();
    expect(await listWindows(stranger)).toEqual([]);
    expect(await listLedger(stranger)).toEqual([]);
    expect(await redeemReward(stranger, randomUUID(), (await listRewards(owner)).available[0].id)).toMatchObject({ ok: false });
  });
});
