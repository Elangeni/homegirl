/**
 * Project Studio rules, pure so they can be tested without a database.
 * Projects have a status and nothing else that measures them; the only progress in
 * the app is whether a commitment window's projects are finished (see xp.ts).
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

/** Crafts the Pattern Library covers, so a window can offer to attach one. */
export const canUsePatterns = (craft: ProjectCraft) => craft === "sewing" || craft === "knitting" || craft === "crochet";
