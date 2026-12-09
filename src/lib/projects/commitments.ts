/**
 * Commitment windows and the XP ledger. Takes the signed-in owner's client, so
 * row-level security applies. Awards, bonuses and reversals are written by the
 * database when a project's status changes; nothing here awards XP directly.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Result } from "./data";
import type { ProjectCraft, ProjectStatus } from "./model";
import { DEFAULT_BONUS_XP, parseXp, windowSummary, windowTitle, type LedgerEntry, type WindowSummary, type XpKind } from "./xp";

export type Commitment = {
  id: string;
  xp: number;
  earned: boolean;
  project: { id: string; name: string; craft: ProjectCraft; status: ProjectStatus; archived: boolean };
};

export type CommitmentWindow = {
  id: string;
  name: string | null;
  /** The name, or "Window 3" from its place among all windows. */
  title: string;
  bonusXp: number;
  createdAt: string;
  completedAt: string | null;
  commitments: Commitment[];
  summary: WindowSummary;
};

type DbError = { message: string; code?: string } | null;
function fail(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}
/** Database rules raise P0001 with a message written for the owner. */
function friendly(error: DbError): Result | null {
  return error?.code === "P0001" ? { ok: false, error: error.message } : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type WindowRow = {
  id: string;
  name: string | null;
  bonus_xp: number;
  created_at: string;
  completed_at: string | null;
  commitments: {
    id: string;
    xp: number;
    award_id: string | null;
    added_at: string;
    projects: { id: string; name: string; craft: ProjectCraft; status: ProjectStatus; archived_at: string | null } | null;
  }[];
};

/** Every window, newest first, each with its commitments and summary. */
export async function listWindows(supabase: SupabaseClient): Promise<CommitmentWindow[]> {
  const { data, error } = await supabase
    .from("commitment_windows")
    .select("id, name, bonus_xp, created_at, completed_at, commitments(id, xp, award_id, added_at, projects(id, name, craft, status, archived_at))")
    .order("created_at", { ascending: true });
  fail("read commitment windows", error);
  const rows = (data ?? []) as unknown as WindowRow[];
  return rows
    .map((w, index) => {
      const commitments = [...w.commitments]
        .sort((a, b) => a.added_at.localeCompare(b.added_at))
        .filter((c) => c.projects)
        .map((c) => ({
          id: c.id,
          xp: c.xp,
          earned: Boolean(c.award_id),
          project: {
            id: c.projects!.id,
            name: c.projects!.name,
            craft: c.projects!.craft,
            status: c.projects!.status,
            archived: Boolean(c.projects!.archived_at),
          },
        }));
      return {
        id: w.id,
        name: w.name,
        title: windowTitle(w.name, index + 1),
        bonusXp: w.bonus_xp,
        createdAt: w.created_at,
        completedAt: w.completed_at,
        commitments,
        summary: windowSummary(
          commitments.map((c) => ({ xp: c.xp, fulfilled: c.earned })),
          w.bonus_xp,
          w.completed_at,
        ),
      };
    })
    .reverse();
}

export type CommitmentItem = { projectId: string; xp: number };

/** Reads "xp:<projectId>" fields for the checked "project" boxes of a form. */
export function itemsFromForm(formData: FormData): Result<CommitmentItem[]> {
  const items: CommitmentItem[] = [];
  for (const raw of formData.getAll("project")) {
    const projectId = String(raw);
    if (!UUID.test(projectId)) return { ok: false, error: "Choose projects from the list." };
    const xp = parseXp(formData.get(`xp:${projectId}`));
    if (xp === null) return { ok: false, error: "Each project's XP is a whole number from 1 to 100,000." };
    items.push({ projectId, xp });
  }
  return { ok: true, value: items };
}

function cleanName(value: unknown): Result<string | null> {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (name.length > 200) return { ok: false, error: "That name is too long (200 characters at most)." };
  return { ok: true, value: name || null };
}

/**
 * Starts a window and adds its first projects. The id comes from the form, so a
 * repeated submit makes one window. Only one window is open at a time.
 */
export async function createWindow(
  supabase: SupabaseClient,
  input: { id: unknown; name: unknown; bonus: unknown; items: CommitmentItem[]; includeFinished: boolean },
): Promise<Result<string>> {
  const id = typeof input.id === "string" && UUID.test(input.id) ? input.id : null;
  if (!id) return { ok: false, error: "Reload the page and try again." };
  const name = cleanName(input.name);
  if (!name.ok) return name;
  const bonus = parseXp(input.bonus ?? DEFAULT_BONUS_XP, { allowZero: true });
  if (bonus === null) return { ok: false, error: "The window bonus is a whole number from 0 to 100,000." };
  if (!input.items.length) return { ok: false, error: "Choose at least one project to commit to." };

  const existing = await supabase.from("commitment_windows").select("id").eq("id", id).maybeSingle();
  fail("read the window", existing.error);
  if (existing.data) return { ok: true, value: id };
  const open = await supabase.from("commitment_windows").select("id", { count: "exact", head: true }).is("completed_at", null);
  fail("read windows", open.error);
  if (open.count) return { ok: false, error: "Finish your current window before starting a new one." };

  const { error } = await supabase.from("commitment_windows").insert({ id, name: name.value, bonus_xp: bonus });
  fail("start the window", error);
  const added = await addToWindow(supabase, id, input.items, input.includeFinished);
  if (!added.ok) {
    // Nothing was committed (adding is one transaction), so the empty window goes too.
    await supabase.from("commitment_windows").delete().eq("id", id);
    return added;
  }
  return { ok: true, value: id };
}

/** Adds projects to an open window. Finished projects count only when includeFinished. */
export async function addToWindow(
  supabase: SupabaseClient,
  windowId: string,
  items: CommitmentItem[],
  includeFinished: boolean,
): Promise<Result> {
  if (!items.length) return { ok: false, error: "Choose at least one project." };
  const { error } = await supabase.rpc("add_commitments", {
    p_window: windowId,
    p_items: items.map((i) => ({ project_id: i.projectId, xp: i.xp })),
    p_include_finished: includeFinished,
  });
  const nice = friendly(error);
  if (nice) return nice;
  fail("add the projects", error);
  return { ok: true };
}

export async function removeCommitment(supabase: SupabaseClient, commitmentId: string): Promise<Result> {
  if (!UUID.test(commitmentId)) return { ok: false, error: "That commitment doesn't exist." };
  const { error } = await supabase.rpc("remove_commitment", { p_commitment: commitmentId });
  const nice = friendly(error);
  if (nice) return nice;
  fail("remove the project", error);
  return { ok: true };
}

export async function setCommitmentXp(supabase: SupabaseClient, commitmentId: string, value: unknown): Promise<Result> {
  const xp = parseXp(value);
  if (xp === null) return { ok: false, error: "XP is a whole number from 1 to 100,000." };
  const { data, error } = await supabase.from("commitments").update({ xp }).eq("id", commitmentId).select("id");
  const nice = friendly(error);
  if (nice) return nice;
  fail("save the XP", error);
  return data?.length ? { ok: true } : { ok: false, error: "That commitment doesn't exist." };
}

export async function updateWindow(supabase: SupabaseClient, windowId: string, input: { name: unknown; bonus: unknown }): Promise<Result> {
  const name = cleanName(input.name);
  if (!name.ok) return name;
  const bonus = parseXp(input.bonus, { allowZero: true });
  if (bonus === null) return { ok: false, error: "The window bonus is a whole number from 0 to 100,000." };
  const { data: current, error: readError } = await supabase.from("commitment_windows").select("bonus_xp, completed_at").eq("id", windowId).maybeSingle();
  fail("read the window", readError);
  if (!current) return { ok: false, error: "That window doesn't exist." };
  // A complete window's bonus is earned; only its name can change.
  const patch = current.completed_at ? { name: name.value } : { name: name.value, bonus_xp: bonus };
  const { error } = await supabase.from("commitment_windows").update(patch).eq("id", windowId);
  const nice = friendly(error);
  if (nice) return nice;
  fail("save the window", error);
  return { ok: true };
}

/** Deletes a window that never earned XP. One with XP history stays, for the ledger. */
export async function deleteWindow(supabase: SupabaseClient, windowId: string): Promise<Result> {
  const { data, error } = await supabase.from("commitment_windows").delete().eq("id", windowId).select("id");
  if (error?.code === "23503") return { ok: false, error: "This window has XP history, so it stays." };
  fail("delete the window", error);
  return data?.length ? { ok: true } : { ok: false, error: "That window doesn't exist." };
}

export async function readBalance(supabase: SupabaseClient, ownerId: string): Promise<number> {
  const { data, error } = await supabase.rpc("xp_balance", { p_owner: ownerId });
  fail("read your XP", error);
  return Number(data ?? 0);
}

type EntryRow = { id: string; kind: XpKind; amount: number; label: string; window_id: string | null; created_at: string };
const toEntry = (e: EntryRow): LedgerEntry => ({
  id: e.id,
  kind: e.kind,
  amount: e.amount,
  label: e.label,
  windowId: e.window_id,
  createdAt: e.created_at,
});

/** The ledger, newest first. */
export async function listLedger(supabase: SupabaseClient, limit = 200): Promise<LedgerEntry[]> {
  const { data, error } = await supabase
    .from("xp_entries")
    .select("id, kind, amount, label, window_id, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  fail("read the XP history", error);
  return ((data ?? []) as EntryRow[]).map(toEntry);
}

/** The newest entry's time, to find what a change wrote afterwards. */
export async function latestEntryAt(supabase: SupabaseClient): Promise<string | null> {
  const [latest] = await listLedger(supabase, 1);
  return latest?.createdAt ?? null;
}

export async function entriesSince(supabase: SupabaseClient, since: string | null): Promise<LedgerEntry[]> {
  let query = supabase.from("xp_entries").select("id, kind, amount, label, window_id, created_at").order("created_at");
  if (since) query = query.gt("created_at", since);
  const { data, error } = await query.limit(50);
  fail("read the XP history", error);
  return ((data ?? []) as EntryRow[]).map(toEntry);
}
