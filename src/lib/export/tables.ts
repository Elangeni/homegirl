/**
 * Reads every table for export through the signed-in owner's client, so row-level
 * security limits it to the owner's rows. Adding a table to the schema means adding
 * it here; a test checks the list against the migrations.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** Every exported table and a stable order to page through it. */
export const EXPORT_TABLES: { name: string; order: string[] }[] = [
  { name: "designers", order: ["id"] },
  { name: "patterns", order: ["id"] },
  { name: "pattern_aliases", order: ["id"] },
  { name: "acquisitions", order: ["id"] },
  { name: "copies", order: ["id"] },
  { name: "resources", order: ["id"] },
  { name: "sources", order: ["id"] },
  { name: "assets", order: ["id"] },
  { name: "field_values", order: ["id"] },
  { name: "jobs", order: ["id"] },
  { name: "review_items", order: ["id"] },
  { name: "enrichment_runs", order: ["id"] },
  { name: "nightly_runs", order: ["id"] },
  { name: "model_readings", order: ["id"] },
  { name: "preferences", order: ["key"] },
  { name: "projects", order: ["id"] },
  { name: "shopping_goals", order: ["id"] },
  { name: "goal_slots", order: ["id"] },
  { name: "goal_slot_projects", order: ["slot_id", "project_id"] },
  { name: "book_tallies", order: ["id"] },
  { name: "commitment_windows", order: ["id"] },
  { name: "commitments", order: ["id"] },
  { name: "reward_tiers", order: ["id"] },
  { name: "rewards", order: ["id"] },
  { name: "reward_redemptions", order: ["id"] },
  { name: "xp_entries", order: ["id"] },
];

const PAGE = 1000;

export type Row = Record<string, unknown>;

export async function readTable(supabase: SupabaseClient, table: { name: string; order: string[] }): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from(table.name).select("*");
    for (const col of table.order) query = query.order(col, { ascending: true });
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw new Error(`Couldn't read ${table.name}: ${error.message}`);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < PAGE) return rows;
  }
}

export async function readAllTables(supabase: SupabaseClient): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  for (const t of EXPORT_TABLES) out[t.name] = await readTable(supabase, t);
  return out;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Quote anything with a delimiter, quote or line break; and neutralise leading
  // characters spreadsheets treat as formulas.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** RFC 4180 CSV with a header of every column seen, in first-seen order. */
export function toCsv(rows: Row[], columns?: string[]): string {
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const lines = [cols.map(csvCell).join(",")];
  for (const r of rows) lines.push(cols.map((c) => csvCell(r[c])).join(","));
  return lines.join("\r\n") + "\r\n";
}

/** Storage objects worth exporting: pattern images, project photos and reward images. */
export function imagePaths(tables: Record<string, Row[]>): { path: string; name: string }[] {
  const seen = new Set<string>();
  const out: { path: string; name: string }[] = [];
  const add = (path: unknown, folder: string, id: unknown) => {
    if (typeof path !== "string" || !path || seen.has(path)) return;
    seen.add(path);
    const file = path.split("/").pop() ?? "image";
    out.push({ path, name: `${folder}/${String(id)}-${file}` });
  };
  for (const a of tables.assets ?? []) add(a.storage_path, "patterns", a.pattern_id ?? a.id);
  for (const p of tables.projects ?? []) add(p.image_path, "projects", p.id);
  for (const r of tables.rewards ?? []) add(r.image_path, "rewards", r.id);
  return out;
}
