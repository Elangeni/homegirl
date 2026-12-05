"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import {
  createGoal,
  createProject,
  listGoals,
  setArchived,
  setGoalClosed,
  setProjectImage,
  updateProject,
  type Result,
} from "@/lib/projects/data";
import { celebrationFor, type Celebration } from "@/lib/projects/model";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type FormState =
  | { status: "idle" }
  | { status: "saved"; note?: string; celebrate?: Celebration }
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

function state(result: Result<unknown>, celebrate?: Celebration | null): FormState {
  if (!result.ok) return { status: "error", message: result.error };
  refresh();
  return { status: "saved", note: result.note, ...(celebrate ? { celebrate } : {}) };
}

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

/**
 * Runs a status change and works out whether it's worth a celebration: goal progress
 * is read before and after, and only a newly satisfied slot or goal counts.
 */
async function withCelebration<T>(
  status: unknown,
  work: (s: Client, ownerId: string) => Promise<Result<T>>,
): Promise<{ result: Result<T>; celebrate: Celebration | null }> {
  let celebrate: Celebration | null = null;
  const result = await withClient(async (s, ownerId) => {
    const before = status === "completed" ? await listGoals(s) : null;
    const out = await work(s, ownerId);
    if (out.ok && before) celebrate = celebrationFor(before, await listGoals(s));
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

export async function setUpGoal(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await withClient((s, ownerId) =>
    createGoal(s, ownerId, {
      name: formData.get("name"),
      rules: formData.get("rules"),
      required: formData.get("required"),
      slots: formData.get("slots"),
    }),
  );
  if (!result.ok) return { status: "error", message: result.error };
  redirect("/projects");
}

export async function closeGoal(goalId: string, closed: boolean): Promise<FormState> {
  return state(await withClient((s) => setGoalClosed(s, goalId, closed)));
}
