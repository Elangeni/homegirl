// Runs against a local Supabase stack, never production (see data.db.test.ts).
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addToWindow,
  finishWindow,
  listLedger,
  listWindows,
  readBalance,
  removeCommitment,
  reorderWindow,
  setCommitmentXp,
  swapCommitment,
  updateWindow,
} from "./commitments";
import { createProject, getProject, setArchived, updateProject } from "./data";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

describe.skipIf(!enabled)("editing an open window", () => {
  let owner: SupabaseClient;
  let ownerId: string;
  let stranger: SupabaseClient;
  let windowId: string;
  let ids: Record<"a" | "b" | "c" | "spare" | "other", string>;
  const run = Date.now().toString(36);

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
  const current = async () => (await listWindows(owner)).find((w) => w.id === windowId)!;
  const names = async () => (await current()).commitments.map((c) => c.project.name);
  const slot = async (projectId: string) => (await current()).commitments.find((c) => c.project.id === projectId)!.id;
  const finish = (id: string) => updateProject(owner, id, { status: "completed" });

  beforeAll(async () => {
    const me = await signedIn(`window-owner-${run}@example.com`);
    owner = me.client;
    ownerId = me.id;
    stranger = (await signedIn(`window-stranger-${run}@example.com`)).client;
  });

  // Each test gets its own open window of A, B and C (20 XP each, 50 bonus) and two backlog projects.
  beforeEach(async () => {
    ids = {} as typeof ids;
    for (const key of ["a", "b", "c", "spare", "other"] as const) {
      const made = await createProject(owner, ownerId, { name: key.toUpperCase(), craft: "sewing", notes: `Notes for ${key}` });
      ids[key] = made.ok ? made.value! : "";
    }
    windowId = randomUUID();
    const { error } = await owner.from("commitment_windows").insert({ id: windowId, name: null, bonus_xp: 50 });
    expect(error).toBeNull();
    const items = [ids.a, ids.b, ids.c].map((projectId) => ({ projectId, xp: 20 }));
    expect(await addToWindow(owner, windowId, items, false)).toEqual({ ok: true });
  });

  it("moves a project to the backlog without touching it or the ledger, and recounts", async () => {
    await finish(ids.a);
    const before = { balance: await balance(), ledger: await listLedger(owner), project: await getProject(owner, ids.b) };
    expect(await removeCommitment(owner, await slot(ids.b))).toEqual({ ok: true });
    expect((await current()).summary).toMatchObject({ fulfilled: 1, total: 2, complete: false });
    expect(await getProject(owner, ids.b)).toEqual({ ...before.project, commitment: null });
    expect(await balance()).toBe(before.balance);
    expect(await listLedger(owner)).toEqual(before.ledger);
  });

  it("swaps in place, keeps the count, and is safe to repeat", async () => {
    await setCommitmentXp(owner, await slot(ids.b), "40");
    const ledger = await listLedger(owner);
    const id = await slot(ids.b);
    expect(await swapCommitment(owner, id, ids.spare)).toEqual({ ok: true });
    expect(await swapCommitment(owner, id, ids.spare)).toEqual({ ok: true });
    expect(await names()).toEqual(["A", "SPARE", "C"]);
    expect((await current()).commitments[1].xp).toBe(40);
    expect((await current()).summary).toMatchObject({ total: 3, fulfilled: 0 });
    expect((await getProject(owner, ids.b))?.commitment).toBeNull();
    expect(await listLedger(owner)).toEqual(ledger);
  });

  it("pays each project and the bonus once, however often projects are swapped around", async () => {
    const start = await balance();
    const id = await slot(ids.b);
    await swapCommitment(owner, id, ids.spare);
    await swapCommitment(owner, id, ids.b);
    await swapCommitment(owner, id, ids.spare);
    await finish(ids.b); // in the backlog now: earns nothing
    expect(await balance()).toBe(start);
    await finish(ids.a);
    await finish(ids.spare);
    expect(await balance()).toBe(start + 40);
    await finish(ids.c);
    expect((await current()).completedAt).not.toBeNull();
    expect(await balance()).toBe(start + 60 + 50);
  });

  it("keeps finished projects and their XP in the window", async () => {
    await finish(ids.a);
    const earned = await balance();
    expect(await removeCommitment(owner, await slot(ids.a))).toMatchObject({ ok: false });
    expect(await swapCommitment(owner, await slot(ids.a), ids.spare)).toMatchObject({ ok: false });
    expect(await names()).toEqual(["A", "B", "C"]);
    expect(await balance()).toBe(earned);
  });

  it("never awards XP for bringing in finished, archived or already placed projects", async () => {
    const start = await balance();
    await finish(ids.spare);
    await setArchived(owner, ids.other, true);
    expect(await addToWindow(owner, windowId, [{ projectId: ids.spare, xp: 20 }], true)).toMatchObject({ ok: false });
    expect(await swapCommitment(owner, await slot(ids.b), ids.spare)).toMatchObject({ ok: false });
    expect(await swapCommitment(owner, await slot(ids.b), ids.other)).toMatchObject({ ok: false });
    expect(await swapCommitment(owner, await slot(ids.b), ids.c)).toMatchObject({ ok: false });
    expect(await names()).toEqual(["A", "B", "C"]);
    expect(await balance()).toBe(start);
  });

  it("doesn't pay the bonus for removing the last unfinished project; wrapping up pays it once", async () => {
    const start = await balance();
    await finish(ids.a);
    await finish(ids.b);
    expect(await finishWindow(owner, windowId)).toMatchObject({ ok: false });
    await removeCommitment(owner, await slot(ids.c));
    expect((await current()).summary).toMatchObject({ fulfilled: 2, total: 2, complete: false });
    expect(await balance()).toBe(start + 40);

    expect(await finishWindow(owner, windowId)).toEqual({ ok: true });
    expect(await finishWindow(owner, windowId)).toEqual({ ok: true });
    expect((await current()).completedAt).not.toBeNull();
    expect(await balance()).toBe(start + 90);
  });

  it("can keep going instead of wrapping up", async () => {
    const start = await balance();
    await finish(ids.a);
    await removeCommitment(owner, await slot(ids.b));
    await removeCommitment(owner, await slot(ids.c));
    expect(await addToWindow(owner, windowId, [{ projectId: ids.spare, xp: 20 }], false)).toEqual({ ok: true });
    expect(await balance()).toBe(start + 20);
    await finish(ids.spare);
    expect(await balance()).toBe(start + 40 + 50);
  });

  it("won't wrap up an empty window", async () => {
    for (const id of [ids.a, ids.b, ids.c]) await removeCommitment(owner, await slot(id));
    expect((await current()).summary).toMatchObject({ total: 0, complete: false });
    expect(await finishWindow(owner, windowId)).toMatchObject({ ok: false });
  });

  it("reorders, and adds new projects at the end", async () => {
    const order = [await slot(ids.c), await slot(ids.a), await slot(ids.b)];
    expect(await reorderWindow(owner, windowId, order)).toEqual({ ok: true });
    await addToWindow(owner, windowId, [{ projectId: ids.spare, xp: 20 }], false);
    expect(await names()).toEqual(["C", "A", "B", "SPARE"]);
  });

  it("renames without touching the bonus, and clears the name again", async () => {
    expect(await updateWindow(owner, windowId, { name: "  Holiday   Sewing " })).toEqual({ ok: true });
    expect(await current()).toMatchObject({ name: "Holiday Sewing", bonusXp: 50 });
    expect(await updateWindow(owner, windowId, { bonus: "70" })).toEqual({ ok: true });
    expect(await current()).toMatchObject({ name: "Holiday Sewing", bonusXp: 70 });
    await updateWindow(owner, windowId, { name: "" });
    expect((await current()).name).toBeNull();
  });

  it("settles a new window of finished and unfinished projects without a passing bonus", async () => {
    await finish(ids.spare);
    const id = randomUUID();
    await owner.from("commitment_windows").insert({ id, name: null, bonus_xp: 50 });
    const before = (await listLedger(owner)).length;
    const items = [ids.spare, ids.other].map((projectId) => ({ projectId, xp: 20 }));
    expect(await addToWindow(owner, id, items, true)).toEqual({ ok: true });
    expect((await listLedger(owner)).slice(0, -before || undefined).map((e) => [e.kind, e.amount])).toEqual([["project", 20]]);
  });

  it("is closed to other accounts", async () => {
    const id = await slot(ids.a);
    expect(await swapCommitment(stranger, id, ids.spare)).toMatchObject({ ok: false });
    expect(await removeCommitment(stranger, id)).toMatchObject({ ok: false });
    expect(await reorderWindow(stranger, windowId, [id])).toMatchObject({ ok: false });
    expect(await finishWindow(stranger, windowId)).toMatchObject({ ok: false });
    expect(await names()).toEqual(["A", "B", "C"]);
  });
});
