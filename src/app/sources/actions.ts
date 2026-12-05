"use server";

import { createHash } from "node:crypto";
import { requireOwner } from "@/lib/auth";
import { planSeedImport } from "@/lib/seed/plan";
import { writeSeedImport, type ImportSummary } from "@/lib/seed/write";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ImportState =
  | { status: "idle" }
  | { status: "done"; summary: ImportSummary }
  | { status: "error"; message: string; problems?: string[] };

const MAX_BYTES = 1_000_000;

/** Imports the seed catalog CSV. The file is read in memory and never stored; each row is kept as a source. */
export async function importSeedCatalog(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const owner = await requireOwner();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose the CSV file first." };
  if (file.size > MAX_BYTES) return { status: "error", message: "That file is larger than the seed catalog should be (1 MB)." };

  const text = await file.text();
  const fileHash = createHash("sha256").update(text).digest("hex").slice(0, 16);
  const plan = planSeedImport(text, fileHash);
  if (plan.problems.length) {
    return { status: "error", message: "Nothing was imported. Fix these in the file and try again:", problems: plan.problems };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error", message: "Supabase isn't connected." };
  try {
    return { status: "done", summary: await writeSeedImport(supabase, owner.id, plan) };
  } catch (error) {
    // Every write is keyed, so running the import again picks up where this stopped.
    const message = error instanceof Error ? error.message : "Something went wrong.";
    return { status: "error", message: `${message} Running the import again is safe; it continues where it stopped.` };
  }
}
