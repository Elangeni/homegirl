/**
 * Project Studio reads and writes. Takes the signed-in owner's client, so row-level
 * security applies throughout; ownerId is passed for inserts.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET, IMAGE_TYPES } from "../enrich/apply";
import {
  goalKey,
  goalProgress,
  parseGoalSlots,
  PROJECT_CRAFTS,
  STATUSES,
  type GoalProgress,
  type ProjectCraft,
  type ProjectStatus,
} from "./model";

export type Result<T = undefined> = { ok: true; value?: T; note?: string } | { ok: false; error: string };

export type Project = {
  id: string;
  name: string;
  craft: ProjectCraft;
  status: ProjectStatus;
  patternId: string | null;
  patternName: string | null;
  notes: string | null;
  imagePath: string | null;
  completedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  /** Names of shopping goals this project can count toward. */
  goals: string[];
};

export type Goal = {
  id: string;
  name: string;
  rules: string | null;
  closedAt: string | null;
  createdAt: string;
  progress: GoalProgress;
  slots: { id: string; position: number; projects: { id: string; name: string; status: ProjectStatus; archived: boolean }[] }[];
};

type DbError = { message: string } | null;
function fail(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

const PROJECT_COLUMNS =
  "id, name, craft, status, pattern_id, notes, image_path, completed_at, archived_at, updated_at, patterns(name), goal_slot_projects(goal_slots(shopping_goals(name)))";

type ProjectRow = {
  id: string;
  name: string;
  craft: ProjectCraft;
  status: ProjectStatus;
  pattern_id: string | null;
  notes: string | null;
  image_path: string | null;
  completed_at: string | null;
  archived_at: string | null;
  updated_at: string;
  patterns: { name: string } | null;
  goal_slot_projects: { goal_slots: { shopping_goals: { name: string } | null } | null }[];
};

function toProject(r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    craft: r.craft,
    status: r.status,
    patternId: r.pattern_id,
    patternName: r.patterns?.name ?? null,
    notes: r.notes,
    imagePath: r.image_path,
    completedAt: r.completed_at,
    archivedAt: r.archived_at,
    updatedAt: r.updated_at,
    goals: [...new Set(r.goal_slot_projects.map((g) => g.goal_slots?.shopping_goals?.name).filter((n): n is string => Boolean(n)))],
  };
}

export async function listProjects(supabase: SupabaseClient, { archived = false } = {}): Promise<Project[]> {
  let query = supabase.from("projects").select(PROJECT_COLUMNS).order("updated_at", { ascending: false });
  query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  const { data, error } = await query;
  fail("read projects", error);
  return ((data ?? []) as unknown as ProjectRow[]).map(toProject);
}

export async function getProject(supabase: SupabaseClient, id: string): Promise<Project | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await supabase.from("projects").select(PROJECT_COLUMNS).eq("id", id).maybeSingle();
  fail("read the project", error);
  return data ? toProject(data as unknown as ProjectRow) : null;
}

export type ProjectInput = {
  name?: unknown;
  craft?: unknown;
  status?: unknown;
  patternId?: unknown;
  notes?: unknown;
};

/** Validates the fields present in input; absent fields are left out. */
export function cleanProjectInput(input: ProjectInput): Result<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
    if (!name) return { ok: false, error: "Give the project a name." };
    if (name.length > 200) return { ok: false, error: "That name is too long (200 characters at most)." };
    out.name = name;
  }
  if (input.craft !== undefined) {
    if (!PROJECT_CRAFTS.some((c) => c.value === input.craft)) return { ok: false, error: "Choose a craft." };
    out.craft = input.craft;
  }
  if (input.status !== undefined) {
    if (!STATUSES.some((s) => s.value === input.status)) return { ok: false, error: "Choose a status." };
    out.status = input.status;
  }
  if (input.patternId !== undefined) {
    const id = typeof input.patternId === "string" ? input.patternId.trim() : "";
    if (id && !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Choose a pattern from the library." };
    out.pattern_id = id || null;
  }
  if (input.notes !== undefined) {
    const notes = typeof input.notes === "string" ? input.notes.replace(/\r\n/g, "\n").trim() : "";
    if (notes.length > 20000) return { ok: false, error: "Notes are limited to 20,000 characters." };
    out.notes = notes || null;
  }
  return { ok: true, value: out };
}

export async function createProject(supabase: SupabaseClient, ownerId: string, input: ProjectInput): Promise<Result<string>> {
  const cleaned = cleanProjectInput({ status: "planned", ...input });
  if (!cleaned.ok) return cleaned;
  if (!cleaned.value!.name) return { ok: false, error: "Give the project a name." };
  const { data, error } = await supabase
    .from("projects")
    .insert({ owner_id: ownerId, craft: "other", ...cleaned.value })
    .select("id")
    .single();
  fail("save the project", error);
  return { ok: true, value: (data as { id: string }).id };
}

export async function updateProject(supabase: SupabaseClient, id: string, input: ProjectInput): Promise<Result> {
  const cleaned = cleanProjectInput(input);
  if (!cleaned.ok) return cleaned;
  if (!Object.keys(cleaned.value!).length) return { ok: true };
  const { data, error } = await supabase.from("projects").update(cleaned.value!).eq("id", id).select("id");
  fail("save the project", error);
  if (!data?.length) return { ok: false, error: "That project doesn't exist." };
  return { ok: true };
}

/** Archive hides a project from the list without deleting it; goal credit is kept. */
export async function setArchived(supabase: SupabaseClient, id: string, archived: boolean): Promise<Result> {
  const { data, error } = await supabase
    .from("projects")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  fail("update the project", error);
  return data?.length ? { ok: true } : { ok: false, error: "That project doesn't exist." };
}

const MAX_PROJECT_IMAGE = 4 * 1024 * 1024;

/** Stores an uploaded photo for a project in private storage, replacing any earlier one. */
export async function setProjectImage(
  supabase: SupabaseClient,
  ownerId: string,
  id: string,
  file: { bytes: ArrayBuffer; type: string } | null,
): Promise<Result> {
  const project = await getProject(supabase, id);
  if (!project) return { ok: false, error: "That project doesn't exist." };
  let path: string | null = null;
  if (file) {
    const type = file.type.split(";")[0].trim().toLowerCase();
    const ext = IMAGE_TYPES[type];
    if (!ext) return { ok: false, error: "That isn't a JPEG, PNG, WebP or GIF image." };
    if (!file.bytes.byteLength || file.bytes.byteLength > MAX_PROJECT_IMAGE) return { ok: false, error: "Images can be up to 4 MB." };
    const hash = createHash("sha256").update(new Uint8Array(file.bytes)).digest("hex").slice(0, 16);
    path = `${ownerId}/projects/${id}/image-${hash}.${ext}`;
    const upload = await supabase.storage.from(BUCKET).upload(path, file.bytes, { contentType: type, upsert: true });
    fail("store the image", upload.error);
  }
  const { error } = await supabase.from("projects").update({ image_path: path }).eq("id", id);
  fail("save the image", error);
  if (project.imagePath && project.imagePath !== path) await supabase.storage.from(BUCKET).remove([project.imagePath]);
  return { ok: true };
}

type GoalRow = {
  id: string;
  name: string;
  rules: string | null;
  required_slots: number;
  closed_at: string | null;
  created_at: string;
  goal_slots: {
    id: string;
    position: number;
    goal_slot_projects: { projects: { id: string; name: string; status: ProjectStatus; archived_at: string | null } | null }[];
  }[];
};

export async function listGoals(supabase: SupabaseClient): Promise<Goal[]> {
  const { data, error } = await supabase
    .from("shopping_goals")
    .select(
      "id, name, rules, required_slots, closed_at, created_at, goal_slots(id, position, goal_slot_projects(projects(id, name, status, archived_at)))",
    )
    .order("created_at", { ascending: false });
  fail("read shopping goals", error);
  return ((data ?? []) as unknown as GoalRow[]).map((g) => {
    const slots = [...g.goal_slots]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({
        id: s.id,
        position: s.position,
        projects: s.goal_slot_projects
          .map((l) => l.projects)
          .filter((p): p is NonNullable<typeof p> => Boolean(p))
          .map((p) => ({ id: p.id, name: p.name, status: p.status, archived: Boolean(p.archived_at) })),
      }));
    return {
      id: g.id,
      name: g.name,
      rules: g.rules,
      closedAt: g.closed_at,
      createdAt: g.created_at,
      progress: goalProgress(slots, g.required_slots),
      slots,
    };
  });
}

/**
 * Sets up a goal and its fixed slots, creating a project for each option. Keyed by
 * name: setting up the same goal again changes nothing. Later projects never join
 * a goal's slots on their own.
 */
export async function createGoal(
  supabase: SupabaseClient,
  ownerId: string,
  input: { name: unknown; rules?: unknown; required: unknown; slots: unknown },
): Promise<Result<string>> {
  const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 200) return { ok: false, error: "Give the goal a name (200 characters at most)." };
  const required = Number(input.required);
  const { slots, problems } = parseGoalSlots(typeof input.slots === "string" ? input.slots : "");
  if (problems.length) return { ok: false, error: problems.join(" ") };
  if (!slots.length) return { ok: false, error: "List the goal's projects, one slot per line." };
  if (slots.length > 100) return { ok: false, error: "A goal can have up to 100 slots." };
  if (!Number.isInteger(required) || required < 1 || required > slots.length) {
    return { ok: false, error: `The number to complete must be between 1 and ${slots.length}.` };
  }
  const rules = typeof input.rules === "string" && input.rules.trim() ? input.rules.trim().slice(0, 2000) : null;
  const { data, error } = await supabase.rpc("create_shopping_goal", {
    p_name: name,
    p_rules: rules,
    p_required: required,
    p_key: goalKey(name),
    p_slots: slots.map((s) => s.options),
  });
  if ((error as { code?: string } | null)?.code === "23505") return { ok: false, error: "A goal with this name is already set up." };
  fail("save the goal", error);
  return { ok: true, value: data as string };
}

/** Closes a goal (its history stays) or reopens it. */
export async function setGoalClosed(supabase: SupabaseClient, id: string, closed: boolean): Promise<Result> {
  const { data, error } = await supabase
    .from("shopping_goals")
    .update({ closed_at: closed ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  fail("update the goal", error);
  return data?.length ? { ok: true } : { ok: false, error: "That goal doesn't exist." };
}
