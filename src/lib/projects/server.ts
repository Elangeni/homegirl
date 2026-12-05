import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { getProject, listGoals, listProjects, type Goal, type Project } from "./data";

/** Data-access entry points for pages: each checks the owner first. */
export async function readStudio(): Promise<{ projects: Project[]; goals: Goal[]; archivedCount: number }> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { projects: [], goals: [], archivedCount: 0 };
  const [projects, goals, archived] = await Promise.all([
    listProjects(supabase),
    listGoals(supabase),
    supabase.from("projects").select("id", { count: "exact", head: true }).not("archived_at", "is", null),
  ]);
  return { projects, goals, archivedCount: archived.count ?? 0 };
}

export async function readArchived(): Promise<Project[]> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  return supabase ? listProjects(supabase, { archived: true }) : [];
}

export async function readProject(id: string): Promise<{ project: Project | null; patterns: { id: string; name: string; designer: string }[] }> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { project: null, patterns: [] };
  const [project, patterns] = await Promise.all([
    getProject(supabase, id),
    supabase.from("patterns").select("id, name, designers(name)").order("name"),
  ]);
  return {
    project,
    patterns: ((patterns.data ?? []) as unknown as { id: string; name: string; designers: { name: string } | null }[]).map((p) => ({
      id: p.id,
      name: p.name,
      designer: p.designers?.name ?? "",
    })),
  };
}
