/**
 * Project Studio reads and writes. Takes the signed-in owner's client, so row-level
 * security applies throughout; ownerId is passed for inserts.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET, IMAGE_TYPES } from "../enrich/apply";
import { PROJECT_CRAFTS, STATUSES, type ProjectCraft, type ProjectStatus } from "./model";
import { attachPatterns, LINKED_PATTERNS, toLinkedPatterns, type LinkedPattern, type LinkRow } from "./patterns";

export type Result<T = undefined> = { ok: true; value?: T; note?: string } | { ok: false; error: string };

export type Project = {
  id: string;
  name: string;
  craft: ProjectCraft;
  status: ProjectStatus;
  /** Patterns from the library this project uses, in the order they were attached. */
  patterns: LinkedPattern[];
  notes: string | null;
  /** What was changed for this one make; the pattern keeps its own notes. */
  alterations: string | null;
  imagePath: string | null;
  completedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  /** The commitment window this project is part of, if any, and what it's worth. */
  commitment: { windowId: string; windowName: string | null; xp: number; earned: boolean } | null;
};

type DbError = { message: string } | null;
function fail(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

const PROJECT_COLUMNS = `id, name, craft, status, notes, alterations, image_path, completed_at, archived_at, updated_at, ${LINKED_PATTERNS}, commitments(xp, award_id, window_id, commitment_windows(name))`;

type ProjectRow = {
  id: string;
  name: string;
  craft: ProjectCraft;
  status: ProjectStatus;
  notes: string | null;
  alterations: string | null;
  image_path: string | null;
  completed_at: string | null;
  archived_at: string | null;
  updated_at: string;
  project_patterns: LinkRow[];
  commitments: CommitmentRow | CommitmentRow[] | null;
};

type CommitmentRow = { xp: number; award_id: string | null; window_id: string; commitment_windows: { name: string | null } | null };

function toProject(r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    craft: r.craft,
    status: r.status,
    patterns: toLinkedPatterns(r.project_patterns),
    notes: r.notes,
    alterations: r.alterations,
    imagePath: r.image_path,
    completedAt: r.completed_at,
    archivedAt: r.archived_at,
    updatedAt: r.updated_at,
    commitment: toCommitment(r.commitments),
  };
}

// A project has at most one commitment (unique project_id), which PostgREST may
// return as an object or a one-item list.
function toCommitment(raw: ProjectRow["commitments"]): Project["commitment"] {
  const c = Array.isArray(raw) ? raw[0] : raw;
  if (!c) return null;
  return { windowId: c.window_id, windowName: c.commitment_windows?.name ?? null, xp: c.xp, earned: Boolean(c.award_id) };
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
  notes?: unknown;
  alterations?: unknown;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  for (const [field, label] of [
    ["notes", "Notes are"],
    ["alterations", "Alterations are"],
  ] as const) {
    if (input[field] === undefined) continue;
    const text = typeof input[field] === "string" ? input[field].replace(/\r\n/g, "\n").trim() : "";
    if (text.length > 20000) return { ok: false, error: `${label} limited to 20,000 characters.` };
    out[field] = text || null;
  }
  return { ok: true, value: out };
}

/**
 * Adds a project, with any patterns it uses. Given an id by the form, sending the same
 * form again makes one project and finishes attaching anything that didn't go through.
 */
export async function createProject(
  supabase: SupabaseClient,
  ownerId: string,
  { id, patternIds = [], ...input }: ProjectInput & { id?: unknown; patternIds?: unknown[] },
): Promise<Result<string>> {
  const cleaned = cleanProjectInput({ status: "planned", ...input });
  if (!cleaned.ok) return cleaned;
  if (!cleaned.value!.name) return { ok: false, error: "Give the project a name." };
  if (id !== undefined && (typeof id !== "string" || !UUID.test(id))) return { ok: false, error: "Reload the page and try again." };
  const { data, error } = await supabase
    .from("projects")
    .insert({ ...(id ? { id } : {}), owner_id: ownerId, craft: "other", ...cleaned.value })
    .select("id")
    .single();
  if (!(id && error?.code === "23505")) fail("save the project", error);
  const projectId = (data as { id: string } | null)?.id ?? (id as string);
  if (patternIds.length) {
    const attached = await attachPatterns(supabase, ownerId, projectId, patternIds);
    if (!attached.ok) return { ok: false, error: `The project is saved, but not its pattern. ${attached.error}` };
  }
  return { ok: true, value: projectId };
}

export async function updateProject(supabase: SupabaseClient, id: string, input: ProjectInput): Promise<Result> {
  const cleaned = cleanProjectInput(input);
  if (!cleaned.ok) return cleaned;
  if (!Object.keys(cleaned.value!).length) return { ok: true };
  const { data, error } = await supabase.from("projects").update(cleaned.value!).eq("id", id).select("id");
  // The ledger refuses to go below zero, e.g. reopening a project whose XP was spent.
  if (error?.code === "P0001") return { ok: false, error: error.message };
  fail("save the project", error);
  if (!data?.length) return { ok: false, error: "That project doesn't exist." };
  return { ok: true };
}

/** Archive hides a project from the list without deleting it; earned XP is kept. */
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
