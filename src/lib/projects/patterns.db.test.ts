// Runs against a local Supabase stack, never production (see data.db.test.ts).
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { createPattern, deletePattern, setManualField, setManualImage } from "../library/edit";
import { NO_REVIEW } from "../library/review-model";
import { removeReview, REVIEW_COLUMNS, saveReview, toReview, type ReviewRow } from "../library/reviews";
import { addToWindow, listLedger, listWindows, readBalance, removeCommitment, swapCommitment } from "./commitments";
import { createProject, getProject, updateProject } from "./data";
import { attachPatterns, detachPattern, listPatternChoices, listPatternProjects, patternUsage, readPatternAsk, replacePattern } from "./patterns";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.HOMEGIRL_DB_TESTS === "1" && /^http:\/\/(127\.0\.0\.1|localhost)/.test(url);

const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
).buffer as ArrayBuffer;

describe.skipIf(!enabled)("pattern ratings and the patterns on projects", () => {
  let owner: SupabaseClient;
  let ownerId: string;
  let stranger: SupabaseClient;
  let strangerId: string;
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

  let count = 0;
  async function pattern(name = `Pattern ${++count}`) {
    const id = randomUUID();
    expect(await createPattern(owner, ownerId, { id, name, designer: "Test Studio", craft: "sewing" })).toMatchObject({ ok: true });
    return id;
  }
  async function project(patternIds: string[] = [], extra = {}) {
    const made = await createProject(owner, ownerId, { name: `Project ${++count}`, craft: "sewing", patternIds, ...extra });
    if (!made.ok) throw new Error(made.error);
    return made.value!;
  }
  const on = async (projectId: string) => (await getProject(owner, projectId))!.patterns.map((p) => p.id);
  const reviewOf = async (patternId: string) => {
    const { data } = await owner.from("pattern_reviews").select(REVIEW_COLUMNS).eq("pattern_id", patternId).maybeSingle();
    return toReview(data as ReviewRow | null);
  };

  beforeAll(async () => {
    ({ client: owner, id: ownerId } = await signedIn(`review-owner-${run}@example.com`));
    ({ client: stranger, id: strangerId } = await signedIn(`review-stranger-${run}@example.com`));
  });

  describe("ratings", () => {
    it("takes stars alone, with no project, then changes only what's given", async () => {
      const id = await pattern();
      expect(await reviewOf(id)).toEqual(NO_REVIEW);
      expect(await saveReview(owner, ownerId, id, { rating: 4.5 })).toMatchObject({ ok: true });
      expect(await reviewOf(id)).toEqual({ ...NO_REVIEW, rating: 4.5 });

      await saveReview(owner, ownerId, id, { fit: 3, makeAgain: "yes", review: "Clear steps", futureNotes: "Size down" });
      await saveReview(owner, ownerId, id, { rating: 5 });
      expect(await reviewOf(id)).toEqual({ ...NO_REVIEW, rating: 5, fit: 3, makeAgain: "yes", review: "Clear steps", futureNotes: "Size down" });

      await saveReview(owner, ownerId, id, { rating: null });
      expect(await reviewOf(id)).toMatchObject({ rating: null, review: "Clear steps" });
    });

    it("can be removed, leaving the pattern", async () => {
      const id = await pattern();
      await saveReview(owner, ownerId, id, { rating: 2, review: "Hm" });
      expect(await removeReview(owner, id)).toMatchObject({ ok: true });
      expect(await reviewOf(id)).toEqual(NO_REVIEW);
      expect((await listPatternChoices(owner)).some((p) => p.id === id)).toBe(true);
    });

    it("refuses out-of-range stars in the database too", async () => {
      const id = await pattern();
      for (const rating of [0, 0.5, 4.2, 5.5]) {
        expect((await owner.from("pattern_reviews").insert({ pattern_id: id, rating })).error).not.toBeNull();
      }
    });

    it("is closed to other accounts", async () => {
      const id = await pattern();
      expect(await saveReview(stranger, strangerId, id, { rating: 1 })).toMatchObject({ ok: false });
      expect(await saveReview(owner, ownerId, id, { rating: 4 })).toMatchObject({ ok: true });
      expect(await saveReview(stranger, strangerId, id, { rating: 1 })).toMatchObject({ ok: false });
      await removeReview(stranger, id);
      expect(await reviewOf(id)).toMatchObject({ rating: 4 });
    });
  });

  describe("attaching", () => {
    it("attaches several in order, once each, and works with none", async () => {
      const [a, b, c] = [await pattern(), await pattern(), await pattern()];
      const id = await project();
      expect(await on(id)).toEqual([]);
      await attachPatterns(owner, ownerId, id, [b]);
      await attachPatterns(owner, ownerId, id, [a, c, a]);
      await attachPatterns(owner, ownerId, id, [b]);
      expect(await on(id)).toEqual([b, a, c]);
    });

    it("creates a project with its patterns, once, however often the form is sent", async () => {
      const a = await pattern();
      const id = randomUUID();
      expect(await project([a], { id, name: "Same form" })).toBe(id);
      expect(await project([a], { id, name: "Same form" })).toBe(id);
      expect(await on(id)).toEqual([a]);
      expect((await owner.from("projects").select("id").eq("name", "Same form")).data).toHaveLength(1);
    });

    it("finishes the job when only the pattern failed the first time", async () => {
      const id = randomUUID();
      const input = { id, name: "Second try", craft: "sewing" };
      expect(await createProject(owner, ownerId, { ...input, patternIds: [randomUUID()] })).toMatchObject({ ok: false });
      const a = await pattern();
      expect(await createProject(owner, ownerId, { ...input, patternIds: [a] })).toEqual({ ok: true, value: id });
      expect(await on(id)).toEqual([a]);
    });

    it("replaces in place, refuses a double, and detaches without deleting anything", async () => {
      const [a, b, c] = [await pattern(), await pattern(), await pattern()];
      const id = await project([a, b]);
      expect(await replacePattern(owner, id, a, b)).toMatchObject({ ok: false });
      expect(await replacePattern(owner, id, a, c)).toMatchObject({ ok: true });
      expect(await on(id)).toEqual([c, b]);
      expect(await replacePattern(owner, id, a, c)).toMatchObject({ ok: false });
      expect(await detachPattern(owner, id, c)).toMatchObject({ ok: true });
      expect(await detachPattern(owner, id, c)).toMatchObject({ ok: true });
      expect(await on(id)).toEqual([b]);
      const left = (await listPatternChoices(owner)).map((p) => p.id);
      expect(left).toEqual(expect.arrayContaining([a, b, c]));
    });

    it("shows the library's own details, so an edit or rating reaches every project", async () => {
      const a = await pattern();
      const [one, two] = [await project([a]), await project([a])];
      await setManualField(owner, ownerId, a, "name", `Renamed ${run}`);
      await saveReview(owner, ownerId, a, { rating: 3.5 });
      for (const id of [one, two]) {
        expect((await getProject(owner, id))!.patterns).toMatchObject([{ name: `Renamed ${run}`, designer: "Test Studio", rating: 3.5 }]);
      }
    });

    it("can't link another account's records, either way round", async () => {
      const a = await pattern();
      const mine = await project();
      const theirs = await createProject(stranger, strangerId, { name: "Theirs", craft: "sewing" });
      expect(await attachPatterns(stranger, strangerId, theirs.ok ? theirs.value! : "", [a])).toMatchObject({ ok: false });
      expect(await attachPatterns(stranger, strangerId, mine, [a])).toMatchObject({ ok: false });
      await attachPatterns(owner, ownerId, mine, [a]);
      await detachPattern(stranger, mine, a);
      expect(await on(mine)).toEqual([a]);
    });

    it("carries over a pattern saved by the earlier version of the app", async () => {
      const [a, b] = [await pattern(), await pattern()];
      const { data } = await owner.from("projects").insert({ owner_id: ownerId, name: "Old way", craft: "sewing", pattern_id: a }).select("id").single();
      expect(await on(data!.id)).toEqual([a]);
      await owner.from("projects").update({ pattern_id: b }).eq("id", data!.id);
      expect(await on(data!.id)).toEqual([b]);
      // The query that version makes still means one thing.
      expect((await owner.from("projects").select("pattern_id, patterns(name)").eq("id", data!.id).single()).error).toBeNull();
    });
  });

  it("deletes a pattern with its images and rating, and leaves its projects whole", async () => {
    const [a, b] = [await pattern(), await pattern()];
    await setManualImage(owner, ownerId, a, "cover", { kind: "file", bytes: PNG, type: "image/png" });
    await saveReview(owner, ownerId, a, { rating: 4 });
    const id = await project([a, b], { notes: "Linen, size 12", alterations: "Dropped the hem" });
    const { data: image } = await owner.from("assets").select("storage_path").eq("pattern_id", a).single();

    expect(await deletePattern(stranger, a)).toMatchObject({ ok: false });
    expect(await deletePattern(owner, a)).toEqual({ ok: true });
    expect(await deletePattern(owner, a)).toMatchObject({ ok: false });
    expect(await getProject(owner, id)).toMatchObject({ notes: "Linen, size 12", alterations: "Dropped the hem", patterns: [{ id: b }] });
    expect(await reviewOf(a)).toEqual(NO_REVIEW);
    expect((await owner.storage.from("pattern-images").download(image!.storage_path)).error).not.toBeNull();
  });

  it("lists every project made from a pattern, and counts the finished ones", async () => {
    const a = await pattern();
    const [first, second] = [await project([a], { alterations: "Took in the waist" }), await project([a])];
    await project([a], { status: "in_progress" });
    await project([a], { status: "paused" });
    await project([a]);
    await project([await pattern()], { status: "completed" });
    for (const id of [first, second]) await updateProject(owner, id, { status: "completed" });
    const usage = patternUsage(await listPatternProjects(owner, a));
    expect(usage.made).toBe(2);
    expect(usage.groups.map((g) => [g.label, g.projects.length])).toEqual([["In progress", 1], ["Planned", 1], ["Paused", 1], ["Completed", 2]]);
    expect(usage.groups[3].projects.map((p) => p.id)).toEqual([second, first]);
    expect(usage.groups[3].projects[1]).toMatchObject({ alterations: "Took in the waist", completedAt: expect.any(String) });
  });

  it("asks about a finished project's patterns with what's already saved, and nothing when it has none", async () => {
    const [a, b] = [await pattern(), await pattern()];
    await saveReview(owner, ownerId, a, { rating: 4, futureNotes: "Lengthen", review: "Good" });
    const id = await project([a, b]);
    expect((await readPatternAsk(owner, id))!.patterns.map((p) => [p.id, p.review])).toEqual([
      [a, { rating: 4, makeAgain: null, futureNotes: "Lengthen" }],
      [b, { rating: null, makeAgain: null, futureNotes: null }],
    ]);
    expect(await readPatternAsk(owner, await project())).toBeNull();
  });

  it("keeps patterns through window moves, and never touches XP", async () => {
    const [a, b] = [await pattern(), await pattern()];
    const [placed, spare] = [await project([a, b]), await project()];
    const windowId = randomUUID();
    await owner.from("commitment_windows").insert({ id: windowId, name: null, bonus_xp: 50 });
    const current = async () => (await listWindows(owner)).find((w) => w.id === windowId)!;
    const before = { balance: await readBalance(owner, ownerId), ledger: await listLedger(owner) };

    await addToWindow(owner, windowId, [{ projectId: placed, xp: 20 }], false);
    expect((await current()).commitments[0].project.patterns.map((p) => p.id)).toEqual([a, b]);

    await swapCommitment(owner, (await current()).commitments[0].id, spare);
    expect(await on(placed)).toEqual([a, b]);
    await attachPatterns(owner, ownerId, spare, [a]);
    await swapCommitment(owner, (await current()).commitments[0].id, placed);
    await removeCommitment(owner, (await current()).commitments[0].id);
    expect(await on(placed)).toEqual([a, b]);

    // Into a different window.
    const other = randomUUID();
    await owner.from("commitment_windows").insert({ id: other, name: null, bonus_xp: 30 });
    await addToWindow(owner, other, [{ projectId: placed, xp: 20 }], false);
    await saveReview(owner, ownerId, a, { rating: 5 });
    await detachPattern(owner, placed, b);
    expect(await listLedger(owner)).toEqual(before.ledger);

    // Finishing pays exactly what it always did, and what happens to its patterns after pays nothing.
    await updateProject(owner, placed, { status: "completed" });
    expect(await readBalance(owner, ownerId)).toBe(before.balance + 50);
    await saveReview(owner, ownerId, a, { rating: 1 });
    await attachPatterns(owner, ownerId, placed, [b]);
    await deletePattern(owner, a);
    expect(await on(placed)).toEqual([b]);
    expect(await readBalance(owner, ownerId)).toBe(before.balance + 50);
  });
});
