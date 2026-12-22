"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import {
  addToWindow,
  createWindow,
  deleteWindow,
  entriesSince,
  finishWindow,
  itemsFromForm,
  latestEntryAt,
  listWindows,
  readBalance,
  removeCommitment,
  reorderWindow,
  setCommitmentXp,
  swapCommitment,
  updateWindow,
} from "@/lib/projects/commitments";
import { createProject, setArchived, setProjectImage, updateProject, type Result } from "@/lib/projects/data";
import { DEFAULT_COMMITMENT_XP, momentFor, type XpMoment } from "@/lib/projects/xp";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type FormState =
  | { status: "idle" }
  | { status: "saved"; note?: string; celebrate?: XpMoment }
  | { status: "error"; message: string };

async function withClient<T>(work: (supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>, ownerId: string) => Promise<Result<T>>) {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Supabase isn't connected." } as Result<T>;
  try {
    return await work(supabase, owner.id);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Something went wrong." } as Result<T>;
  }
}

function state(result: Result<unknown>, celebrate?: XpMoment | null): FormState {
  if (!result.ok) return { status: "error", message: result.error };
  refresh();
  return { status: "saved", note: result.note, ...(celebrate ? { celebrate } : {}) };
}

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

/**
 * Runs a status change and works out whether it's worth a celebration. The database
 * awards XP itself; this only reads what the change wrote to the ledger, so XP
 * earned gets a toast and a completed window gets the bigger moment.
 */
async function withCelebration<T>(
  status: unknown,
  work: (s: Client, ownerId: string) => Promise<Result<T>>,
): Promise<{ result: Result<T>; celebrate: XpMoment | null }> {
  let celebrate: XpMoment | null = null;
  const result = await withClient(async (s, ownerId) => {
    const watch = status === "completed";
    const before = watch ? await latestEntryAt(s) : null;
    const out = await work(s, ownerId);
    if (out.ok && watch) {
      const entries = await entriesSince(s, before);
      if (entries.length) celebrate = momentFor(entries, await listWindows(s), await readBalance(s, ownerId));
    }
    return out;
  });
  return { result, celebrate };
}

/** Quick add from the list: name, craft and status. */
export async function addProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await withClient((s, ownerId) =>
    createProject(s, ownerId, { name: formData.get("name"), craft: formData.get("craft"), status: formData.get("status") ?? "planned" }),
  );
  return state(result);
}

/** One-tap status change from the list. */
export async function changeStatus(projectId: string, status: string): Promise<FormState> {
  const { result, celebrate } = await withCelebration(status, (s) => updateProject(s, projectId, { status }));
  return state(result, celebrate);
}

export async function saveProject(projectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { result, celebrate } = await withCelebration(formData.get("status"), async (s, ownerId) => {
    const saved = await updateProject(s, projectId, {
      name: formData.get("name"),
      craft: formData.get("craft"),
      status: formData.get("status"),
      patternId: formData.get("patternId") ?? "",
      notes: formData.get("notes") ?? "",
    });
    if (!saved.ok) return saved;
    const file = formData.get("image");
    if (formData.get("removeImage") === "1") return setProjectImage(s, ownerId, projectId, null);
    if (file instanceof File && file.size > 0) {
      return setProjectImage(s, ownerId, projectId, { bytes: await file.arrayBuffer(), type: file.type });
    }
    return saved;
  });
  return state(result.ok ? { ok: true, note: "Saved." } : result, celebrate);
}

export async function archiveProject(projectId: string, archived: boolean): Promise<FormState> {
  return state(await withClient((s) => setArchived(s, projectId, archived)));
}

/** Starts a window with its first projects. */
export async function startWindow(_prev: FormState, formData: FormData): Promise<FormState> {
  const items = itemsFromForm(formData);
  if (!items.ok) return { status: "error", message: items.error };
  const result = await withClient((s) =>
    createWindow(s, {
      id: formData.get("id"),
      name: formData.get("name"),
      bonus: formData.get("bonus"),
      items: items.value!,
      includeFinished: formData.get("includeFinished") === "1",
    }),
  );
  if (!result.ok) return { status: "error", message: result.error };
  redirect(`/projects/windows/${result.value}`);
}

/** Adds one backlog project to the end of an open window. Earns nothing by itself. */
export async function addToOpenWindow(windowId: string, projectId: string): Promise<FormState> {
  return state(await withClient((s) => addToWindow(s, windowId, [{ projectId, xp: DEFAULT_COMMITMENT_XP }], false)));
}

/** Moves an unfinished project back to the backlog. */
export async function moveToBacklog(commitmentId: string): Promise<FormState> {
  return state(await withClient((s) => removeCommitment(s, commitmentId)));
}

export async function swapProject(commitmentId: string, projectId: string): Promise<FormState> {
  return state(await withClient((s) => swapCommitment(s, commitmentId, projectId)));
}

export async function reorderProjects(windowId: string, commitmentIds: string[]): Promise<FormState> {
  return state(await withClient((s) => reorderWindow(s, windowId, commitmentIds)));
}

/** Wraps up a window whose projects are all done. */
export async function wrapUpWindow(windowId: string): Promise<FormState> {
  const { result, celebrate } = await withCelebration("completed", (s) => finishWindow(s, windowId));
  return state(result, celebrate);
}

export async function changeCommitmentXp(commitmentId: string, xp: string): Promise<FormState> {
  return state(await withClient((s) => setCommitmentXp(s, commitmentId, xp)));
}

export async function renameWindow(windowId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await withClient((s) => updateWindow(s, windowId, { name: formData.get("name") }));
  return state(result.ok ? { ok: true, note: "Saved." } : result);
}

export async function saveBonus(windowId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await withClient((s) => updateWindow(s, windowId, { bonus: formData.get("bonus") }));
  return state(result.ok ? { ok: true, note: "Saved." } : result);
}

export async function removeWindow(windowId: string): Promise<FormState> {
  const result = await withClient((s) => deleteWindow(s, windowId));
  if (!result.ok) return { status: "error", message: result.error };
  redirect("/projects");
}
