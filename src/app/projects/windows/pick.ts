import type { Project } from "@/lib/projects/data";
import { PROJECT_CRAFTS, STATUSES } from "@/lib/projects/model";
import type { PickableProject } from "./ProjectPicker";

const CRAFT = Object.fromEntries(PROJECT_CRAFTS.map((c) => [c.value, c.label]));
const STATUS = Object.fromEntries(STATUSES.map((s) => [s.value, s.label]));

export function pickable(projects: Project[]): PickableProject[] {
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    meta: [CRAFT[p.craft], STATUS[p.status]].join(" · "),
    finished: p.status === "completed",
  }));
}
