import "server-only";
import { requireOwner } from "../auth";
import { createSupabaseServerClient } from "../supabase/server";
import { listLedger, listWindows, readBalance, type CommitmentWindow } from "./commitments";
import { getProject, listProjects, type Project } from "./data";
import { getReward, listRewards, listTiers, type Reward, type Tier } from "./rewards";
import type { LedgerEntry } from "./xp";

/** Data-access entry points for pages: each checks the owner first. */
export async function readStudio(): Promise<{ projects: Project[]; windows: CommitmentWindow[]; balance: number; archivedCount: number }> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { projects: [], windows: [], balance: 0, archivedCount: 0 };
  const [projects, windows, balance, archived] = await Promise.all([
    listProjects(supabase),
    listWindows(supabase),
    readBalance(supabase, owner.id),
    supabase.from("projects").select("id", { count: "exact", head: true }).not("archived_at", "is", null),
  ]);
  return { projects, windows, balance, archivedCount: archived.count ?? 0 };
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

/** Windows and the projects that could still be committed (not in any window yet). */
export async function readWindows(): Promise<{ windows: CommitmentWindow[]; uncommitted: Project[] }> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { windows: [], uncommitted: [] };
  const [windows, projects] = await Promise.all([listWindows(supabase), listProjects(supabase)]);
  return { windows, uncommitted: projects.filter((p) => !p.commitment) };
}

export async function readShop(): Promise<{ balance: number; available: Reward[]; redeemed: Reward[]; ledger: LedgerEntry[]; tiers: Tier[] }> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { balance: 0, available: [], redeemed: [], ledger: [], tiers: [] };
  // Tiers first: they're made on first use, and rewards refer to them.
  const tiers = await listTiers(supabase);
  const [balance, rewards, ledger] = await Promise.all([readBalance(supabase, owner.id), listRewards(supabase), listLedger(supabase)]);
  return { balance, ...rewards, ledger, tiers };
}

export async function readReward(id: string): Promise<{ reward: Reward | null; tiers: Tier[] }> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { reward: null, tiers: [] };
  const tiers = await listTiers(supabase);
  return { reward: await getReward(supabase, id), tiers };
}

export async function readTiers(): Promise<Tier[]> {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  return supabase ? listTiers(supabase) : [];
}
