"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import type { Result } from "@/lib/projects/data";
import { createReward, deleteReward, redeemReward, setRewardImage, undoRedemption, updateReward, updateTier } from "@/lib/projects/rewards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ShopState = { status: "idle" } | { status: "saved"; note?: string } | { status: "error"; message: string };

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

async function withClient<T>(work: (supabase: Client, ownerId: string) => Promise<Result<T>>): Promise<Result<T>> {
  const owner = await requireOwner();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Supabase isn't connected." };
  try {
    return await work(supabase, owner.id);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Something went wrong." };
  }
}

function state(result: Result<unknown>, note?: string): ShopState {
  if (!result.ok) return { status: "error", message: result.error };
  refresh();
  return { status: "saved", note };
}

function fields(formData: FormData) {
  return {
    title: formData.get("title"),
    tierId: formData.get("tierId"),
    linkUrl: formData.get("linkUrl"),
    imageUrl: formData.get("imageUrl"),
  };
}

async function applyImage(s: Client, ownerId: string, id: string, formData: FormData): Promise<Result> {
  if (formData.get("removeImage") === "1") return setRewardImage(s, ownerId, id, null);
  const file = formData.get("image");
  if (file instanceof File && file.size > 0) return setRewardImage(s, ownerId, id, { bytes: await file.arrayBuffer(), type: file.type });
  return { ok: true };
}

export async function addReward(_prev: ShopState, formData: FormData): Promise<ShopState> {
  const result = await withClient(async (s, ownerId) => {
    const made = await createReward(s, ownerId, fields(formData));
    if (!made.ok) return made;
    return applyImage(s, ownerId, made.value!, formData);
  });
  return state(result, "Added to the shop.");
}

export async function saveReward(id: string, _prev: ShopState, formData: FormData): Promise<ShopState> {
  const result = await withClient(async (s, ownerId) => {
    const saved = await updateReward(s, id, fields(formData));
    if (!saved.ok) return saved;
    return applyImage(s, ownerId, id, formData);
  });
  return state(result, "Saved.");
}

export async function removeReward(id: string): Promise<ShopState> {
  const result = await withClient((s) => deleteReward(s, id));
  if (!result.ok) return { status: "error", message: result.error };
  redirect("/projects/shop");
}

/** Spends XP on a reward. The id is made in the browser per press, so retries spend once. */
export async function redeem(redemptionId: string, rewardId: string): Promise<ShopState> {
  return state(await withClient((s) => redeemReward(s, redemptionId, rewardId)));
}

export async function undoRedeem(redemptionId: string): Promise<ShopState> {
  return state(await withClient((s) => undoRedemption(s, redemptionId)), "Undone. The XP is back.");
}

/** Settings: renames and reprices the tiers. Each row of the form is one tier. */
export async function saveTiers(_prev: ShopState, formData: FormData): Promise<ShopState> {
  const result = await withClient(async (s) => {
    for (const id of formData.getAll("tier")) {
      const saved = await updateTier(s, String(id), { name: formData.get(`name:${id}`), xpCost: formData.get(`cost:${id}`) });
      if (!saved.ok) return saved;
    }
    return { ok: true };
  });
  return state(result, "Saved. Rewards on the shelf now cost their tier’s price.");
}
