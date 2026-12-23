/**
 * Patterns linked to projects. Only the link is stored, so what a project shows of a
 * pattern is always the library's own record. Nothing here touches windows or XP.
 * Takes the signed-in owner's client, so row-level security applies throughout.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PatternReview } from "../library/review-model";
import { REVIEW_COLUMNS, reviewRow, toReview, type ReviewRow } from "../library/reviews";
import type { Outcome } from "../outcome";
import type { ProjectCraft, ProjectStatus } from "./model";

export type LinkedPattern = {
  id: string;
  name: string;
  designer: string;
  category: string | null;
  coverId: string | null;
  lineDrawingId: string | null;
  /** The owner's overall rating; null is unrated. */
  rating: number | null;
};

const PATTERN = "id, name, category, designers(name), assets(id, role, created_at), pattern_reviews(rating)";

/** Add to a select on projects, then read with toLinkedPatterns. */
export const LINKED_PATTERNS = `project_patterns(created_at, patterns(${PATTERN}))`;

type PatternRow = {
  id: string;
  name: string;
  category: string | null;
  designers: { name: string } | null;
  assets: { id: string; role: string; created_at: string }[];
  pattern_reviews: { rating: number | null } | { rating: number | null }[] | null;
};
export type LinkRow = { created_at: string; patterns: PatternRow | null };

function newest(assets: PatternRow["assets"], role: string) {
  return assets.filter((a) => a.role === role).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.id ?? null;
}

function toPattern(p: PatternRow): LinkedPattern {
  return {
    id: p.id,
    name: p.name,
    designer: p.designers?.name ?? "",
    category: p.category,
    coverId: newest(p.assets, "cover"),
    lineDrawingId: newest(p.assets, "line_drawing"),
    rating: reviewRow(p.pattern_reviews)?.rating ?? null,
  };
}

export function toLinkedPatterns(links: LinkRow[]): LinkedPattern[] {
  return [...links]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .flatMap((l) => (l.patterns ? [toPattern(l.patterns)] : []));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const areIds = (...ids: unknown[]) => ids.every((id) => typeof id === "string" && UUID.test(id));
const RELOAD = { ok: false, error: "Reload the page and try again." } as const;
const done: Outcome = { ok: true, value: undefined };

type DbError = { message: string; code?: string } | null;
/** Either side of the link is gone, or isn't the owner's. */
function missing(error: DbError): Outcome | null {
  return error && ["23503", "42501"].includes(error.code ?? "") ? { ok: false, error: "That pattern or project isn't there any more." } : null;
}
function fail(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

/** Every pattern in the library, for choosing one. */
export async function listPatternChoices(supabase: SupabaseClient): Promise<LinkedPattern[]> {
  const { data, error } = await supabase.from("patterns").select(PATTERN).order("name");
  fail("read the library", error);
  return ((data ?? []) as unknown as PatternRow[]).map(toPattern);
}

/** Attaches patterns to a project. One already attached stays as it is. */
export async function attachPatterns(supabase: SupabaseClient, ownerId: string, projectId: string, patternIds: unknown[]): Promise<Outcome> {
  if (!areIds(projectId, ...patternIds)) return RELOAD;
  const rows = [...new Set(patternIds as string[])].map((pattern_id) => ({ owner_id: ownerId, project_id: projectId, pattern_id }));
  if (!rows.length) return done;
  const { error } = await supabase.from("project_patterns").upsert(rows, { onConflict: "project_id,pattern_id", ignoreDuplicates: true });
  const gone = missing(error);
  if (gone) return gone;
  fail("attach the pattern", error);
  return done;
}

/** Takes a pattern off a project. Both records stay. */
export async function detachPattern(supabase: SupabaseClient, projectId: string, patternId: string): Promise<Outcome> {
  if (!areIds(projectId, patternId)) return RELOAD;
  const { error } = await supabase.from("project_patterns").delete().eq("project_id", projectId).eq("pattern_id", patternId);
  fail("detach the pattern", error);
  return done;
}

/** Puts one pattern in another's place, in a single step, so a failure never leaves neither. */
export async function replacePattern(supabase: SupabaseClient, projectId: string, fromId: string, toId: string): Promise<Outcome> {
  if (!areIds(projectId, fromId, toId)) return RELOAD;
  const { data, error } = await supabase
    .from("project_patterns")
    .update({ pattern_id: toId })
    .eq("project_id", projectId)
    .eq("pattern_id", fromId)
    .select("id");
  if (error?.code === "23505") return { ok: false, error: "That pattern is already on this project." };
  const gone = missing(error);
  if (gone) return gone;
  fail("replace the pattern", error);
  return data?.length ? done : { ok: false, error: "That pattern isn't on this project any more." };
}

/** A project made from a pattern, with the notes that belong to that make alone. */
export type PatternProject = {
  id: string;
  name: string;
  craft: ProjectCraft;
  status: ProjectStatus;
  completedAt: string | null;
  archived: boolean;
  imagePath: string | null;
  alterations: string | null;
  notes: string | null;
  updatedAt: string;
};

export async function listPatternProjects(supabase: SupabaseClient, patternId: string): Promise<PatternProject[]> {
  const { data, error } = await supabase
    .from("project_patterns")
    .select("projects(id, name, craft, status, completed_at, archived_at, image_path, alterations, notes, updated_at)")
    .eq("pattern_id", patternId);
  fail("read the projects", error);
  type Row = {
    projects: {
      id: string;
      name: string;
      craft: ProjectCraft;
      status: ProjectStatus;
      completed_at: string | null;
      archived_at: string | null;
      image_path: string | null;
      alterations: string | null;
      notes: string | null;
      updated_at: string;
    } | null;
  };
  return ((data ?? []) as unknown as Row[]).flatMap(({ projects: p }) =>
    p
      ? [
          {
            id: p.id,
            name: p.name,
            craft: p.craft,
            status: p.status,
            completedAt: p.completed_at,
            archived: Boolean(p.archived_at),
            imagePath: p.image_path,
            alterations: p.alterations,
            notes: p.notes,
            updatedAt: p.updated_at,
          },
        ]
      : [],
  );
}

const USAGE_ORDER: { status: ProjectStatus; label: string }[] = [
  { status: "in_progress", label: "In progress" },
  { status: "planned", label: "Planned" },
  { status: "paused", label: "Paused" },
  { status: "completed", label: "Completed" },
];

/** A pattern's projects by status, newest first, and how many were finished (archived ones too). */
export function patternUsage(projects: PatternProject[]): { made: number; groups: { label: string; projects: PatternProject[] }[] } {
  const when = (p: PatternProject) => p.completedAt ?? p.updatedAt;
  return {
    made: projects.filter((p) => p.status === "completed").length,
    groups: USAGE_ORDER.map(({ status, label }) => ({
      label,
      projects: projects.filter((p) => p.status === status).sort((a, b) => when(b).localeCompare(when(a))),
    })).filter((g) => g.projects.length),
  };
}

/** What to ask after finishing a project: its patterns, with what the owner already thinks of each. */
export type PatternAsk = {
  projectName: string;
  patterns: { id: string; name: string; designer: string; review: Pick<PatternReview, "rating" | "makeAgain" | "futureNotes"> }[];
};

/** Null when the project has no patterns, so nothing is asked. */
export async function readPatternAsk(supabase: SupabaseClient, projectId: string): Promise<PatternAsk | null> {
  const { data, error } = await supabase
    .from("projects")
    .select(`name, project_patterns(created_at, patterns(id, name, designers(name), pattern_reviews(${REVIEW_COLUMNS})))`)
    .eq("id", projectId)
    .maybeSingle();
  fail("read the project's patterns", error);
  type Row = {
    name: string;
    project_patterns: {
      created_at: string;
      patterns: { id: string; name: string; designers: { name: string } | null; pattern_reviews: ReviewRow | ReviewRow[] | null } | null;
    }[];
  };
  const row = data as unknown as Row | null;
  const patterns = (row?.project_patterns ?? [])
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .flatMap(({ patterns: p }) => {
      if (!p) return [];
      const { rating, makeAgain, futureNotes } = toReview(p.pattern_reviews);
      return [{ id: p.id, name: p.name, designer: p.designers?.name ?? "", review: { rating, makeAgain, futureNotes } }];
    });
  return row && patterns.length ? { projectName: row.name, patterns } : null;
}
