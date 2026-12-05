/**
 * Project Studio rules, pure so they can be tested without a database.
 * Projects have a status and nothing else that measures them; the only progress in
 * the app is a shopping goal's count of satisfied slots.
 */
export type ProjectStatus = "planned" | "in_progress" | "paused" | "completed";
export type ProjectCraft = "sewing" | "knitting" | "crochet" | "quilting" | "leatherwork" | "other";

export const STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "in_progress", label: "In progress" },
  { value: "planned", label: "Planned" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
];

export const PROJECT_CRAFTS: { value: ProjectCraft; label: string }[] = [
  { value: "sewing", label: "Sewing" },
  { value: "knitting", label: "Knitting" },
  { value: "crochet", label: "Crochet" },
  { value: "quilting", label: "Quilting" },
  { value: "leatherwork", label: "Leatherwork" },
  { value: "other", label: "Other" },
];

const STATUS_WORDS: Record<string, ProjectStatus> = {
  planned: "planned",
  "not started": "planned",
  waiting: "planned",
  "in progress": "in_progress",
  started: "in_progress",
  paused: "paused",
  completed: "completed",
  done: "completed",
  finished: "completed",
};

export type SlotOption = { name: string; craft: ProjectCraft; status: ProjectStatus };
export type ParsedSlot = { position: number; options: SlotOption[] };

/**
 * Reads a goal's slots, one per line. Alternatives are joined with " OR "; each may end
 * with "(craft)" and "[status]". Leading numbers are ignored. Unknown statuses are an
 * error rather than a guess; a missing status means Planned.
 *
 *   Greenstyle Discovery Jacket for me (sewing)
 *   Trousers, pair 1 (sewing) OR Corduroy jeans (sewing)
 *   Navy leather tote (leatherwork) [completed]
 */
export function parseGoalSlots(text: string): { slots: ParsedSlot[]; problems: string[] } {
  const slots: ParsedSlot[] = [];
  const problems: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, index) => {
    const body = line.replace(/^\d+[.)]\s*/, "");
    const options: SlotOption[] = [];
    for (const part of body.split(/\s+OR\s+/)) {
      let rest = part.trim().replace(/\.$/, "");
      let status: ProjectStatus = "planned";
      let craft: ProjectCraft = "other";
      const statusMatch = rest.match(/\s*\[([^\]]+)\]\s*$/);
      if (statusMatch) {
        const word = statusMatch[1].trim().toLowerCase();
        if (!STATUS_WORDS[word]) problems.push(`Line ${index + 1}: “${statusMatch[1]}” isn't a status (planned, in progress, paused, completed).`);
        status = STATUS_WORDS[word] ?? "planned";
        rest = rest.slice(0, statusMatch.index).trim();
      }
      const craftMatch = rest.match(/\s*\(([^)]+)\)\s*$/);
      if (craftMatch && PROJECT_CRAFTS.some((c) => c.value === craftMatch[1].trim().toLowerCase())) {
        craft = craftMatch[1].trim().toLowerCase() as ProjectCraft;
        rest = rest.slice(0, craftMatch.index).trim();
      }
      if (!rest) problems.push(`Line ${index + 1} has an empty project name.`);
      else if (rest.length > 200) problems.push(`Line ${index + 1}: a project name is longer than 200 characters.`);
      else options.push({ name: rest, craft, status });
    }
    if (options.length) slots.push({ position: slots.length + 1, options });
  });
  return { slots, problems };
}

export type GoalProgress = { total: number; required: number; completed: number; remaining: number; reached: boolean };

/**
 * One credit per slot whose projects include at least one completed project, so a
 * slot with both alternatives completed still counts once. Archiving a completed
 * project keeps its credit; reopening it removes the credit.
 */
export function goalProgress(slots: { projects: { status: ProjectStatus }[] }[], required: number): GoalProgress {
  const completed = slots.filter((s) => s.projects.some((p) => p.status === "completed")).length;
  const remaining = Math.max(0, required - completed);
  return { total: slots.length, required, completed, remaining, reached: remaining === 0 };
}

/** Stable key for a goal, so setting up the same goal twice changes nothing. */
export function goalKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

/**
 * A moment worth celebrating after a status change: a goal slot newly satisfied, or a
 * goal newly reached. Nothing is stored; it's shown once and gone. Compares open goals
 * before and after, so completing a second alternative of a done slot, or completing
 * a project outside any goal, celebrates nothing.
 */
export type Celebration = { kind: "slot" | "goal"; goalName: string; completed: number; required: number };

type GoalSnapshot = { id: string; name: string; closedAt: string | null; progress: GoalProgress };

export function celebrationFor(before: GoalSnapshot[], after: GoalSnapshot[]): Celebration | null {
  const prior = new Map(before.map((g) => [g.id, g.progress]));
  let slot: Celebration | null = null;
  for (const g of after) {
    if (g.closedAt) continue;
    const was = prior.get(g.id);
    if (!was) continue;
    const now = g.progress;
    const moment = { goalName: g.name, completed: Math.min(now.completed, now.required), required: now.required };
    if (now.reached && !was.reached) return { kind: "goal", ...moment };
    if (now.completed > was.completed && !slot) slot = { kind: "slot", ...moment };
  }
  return slot;
}
