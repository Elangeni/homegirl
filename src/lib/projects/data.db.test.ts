// Runs against a local Supabase stack (`supabase start`), never production:
//   HOMEGIRL_DB_TESTS=1 node --env-file=.env.local node_modules/.bin/vitest run src/lib/projects
// Skipped otherwise, so CI and plain `npm test` don't need a database.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { createGoal, createProject, listGoals, listProjects, setArchived, updateProject } from "./data";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

describe.skipIf(!enabled)("Project Studio against Postgres with row-level security", () => {
  let owner: SupabaseClient;
  let ownerId: string;
  let stranger: SupabaseClient;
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

  beforeAll(async () => {
    const a = await signedIn(`goal-owner-${run}@example.com`);
    owner = a.client;
    ownerId = a.id;
    stranger = (await signedIn(`stranger-${run}@example.com`)).client;
  });

  it("sets up a goal once, with a fixed baseline", async () => {
    const goal = await createGoal(owner, ownerId, {
      name: "Backlog goal",
      required: 2,
      slots: "Tote (leatherwork) [completed]\nTrousers (sewing) OR Jeans (sewing)\nSocks (knitting) [in progress]",
    });
    expect(goal.ok).toBe(true);
    expect(await createGoal(owner, ownerId, { name: "Backlog goal", required: 1, slots: "X" })).toEqual({
      ok: false,
      error: "A goal with this name is already set up.",
    });
    const [g] = await listGoals(owner);
    expect(g.progress).toEqual({ total: 3, required: 2, completed: 1, remaining: 1, reached: false });
  });

  it("counts a slot once when both alternatives are completed, and drops it on reopening", async () => {
    const [g] = await listGoals(owner);
    const [trousers, jeans] = g.slots[1].projects;
    await updateProject(owner, trousers.id, { status: "completed" });
    await updateProject(owner, jeans.id, { status: "completed" });
    expect((await listGoals(owner))[0].progress).toMatchObject({ completed: 2, remaining: 0, reached: true });

    await updateProject(owner, trousers.id, { status: "in_progress" });
    expect((await listGoals(owner))[0].progress.completed).toBe(2); // jeans still satisfies the slot
    await updateProject(owner, jeans.id, { status: "planned" });
    expect((await listGoals(owner))[0].progress.completed).toBe(1);
    const reopened = (await listProjects(owner)).find((p) => p.id === jeans.id)!;
    expect(reopened.completedAt).toBeNull();
  });

  it("doesn't change the baseline when unrelated projects are added or completed", async () => {
    const extra = await createProject(owner, ownerId, { name: "New idea", craft: "crochet", status: "completed" });
    expect(extra.ok).toBe(true);
    expect((await listGoals(owner))[0].progress).toMatchObject({ total: 3, completed: 1 });
  });

  it("keeps credit when a completed project is archived", async () => {
    const tote = (await listGoals(owner))[0].slots[0].projects[0];
    await setArchived(owner, tote.id, true);
    expect((await listGoals(owner))[0].progress.completed).toBe(1);
    expect((await listProjects(owner)).some((p) => p.id === tote.id)).toBe(false);
    expect((await listProjects(owner, { archived: true })).some((p) => p.id === tote.id)).toBe(true);
  });

  it("rejects bad input", async () => {
    expect(await createProject(owner, ownerId, { name: "  ", craft: "sewing" })).toMatchObject({ ok: false });
    expect(await createProject(owner, ownerId, { name: "X", craft: "weaving" })).toMatchObject({ ok: false });
    expect(await createGoal(owner, ownerId, { name: "Too many", required: 5, slots: "A\nB" })).toMatchObject({ ok: false });
  });

  it("shows another account nothing, and lets it change nothing", async () => {
    expect(await listProjects(stranger)).toEqual([]);
    expect(await listGoals(stranger)).toEqual([]);
    const target = (await listProjects(owner))[0];
    expect(await updateProject(stranger, target.id, { status: "completed" })).toEqual({ ok: false, error: "That project doesn't exist." });
    const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const { data, error } = await anon.from("projects").select("id");
    expect(data ?? []).toEqual([]);
    expect(error?.message ?? "").toMatch(/permission denied|^$/);
    const prefs = await anon.from("preferences").select("key");
    expect(prefs.data ?? []).toEqual([]);
  });
});
