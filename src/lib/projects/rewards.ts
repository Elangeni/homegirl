/**
 * The Whimsy Shop: rewards priced by tier. A reward's XP cost is its tier's, set by the
 * database; changing a tier reprices the rewards on the shelf, never redeemed ones.
 * Redeeming spends XP and moves the reward to the purchased history; it gives
 * permission for a treat and never moves money. Spending and refunds run in the
 * database, in one transaction each.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET, IMAGE_TYPES } from "../enrich/apply";
import type { Result } from "./data";
import { cleanUrl, MAX_REWARD_COST, parseXp, type TierKey } from "./xp";

export type Tier = { id: string; key: TierKey; name: string; xpCost: number };

export type Reward = {
  id: string;
  title: string;
  /** The tier's cost while on the shelf; the price paid once redeemed. */
  xpCost: number;
  tierId: string;
  tierKey: TierKey;
  tierName: string;
  linkUrl: string | null;
  imageUrl: string | null;
  imagePath: string | null;
  /** The live redemption, when the reward has been redeemed and not undone. */
  redemption: { id: string; xpCost: number; redeemedAt: string } | null;
};

type DbError = { message: string; code?: string } | null;
function fail(what: string, error: DbError) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RewardRow = {
  id: string;
  title: string;
  xp_cost: number;
  link_url: string | null;
  image_url: string | null;
  image_path: string | null;
  created_at: string;
  tier_id: string;
  reward_tiers: { key: TierKey; name: string } | null;
  reward_redemptions: { id: string; xp_cost: number; redeemed_at: string; reversed_at: string | null }[];
};

const COLUMNS =
  "id, title, xp_cost, link_url, image_url, image_path, created_at, tier_id, reward_tiers(key, name), reward_redemptions(id, xp_cost, redeemed_at, reversed_at)";

function toReward(r: RewardRow): Reward {
  const live = r.reward_redemptions.find((x) => !x.reversed_at);
  return {
    id: r.id,
    title: r.title,
    xpCost: r.xp_cost,
    tierId: r.tier_id,
    tierKey: r.reward_tiers?.key ?? "little",
    tierName: r.reward_tiers?.name ?? "",
    linkUrl: r.link_url,
    imageUrl: r.image_url,
    imagePath: r.image_path,
    redemption: live ? { id: live.id, xpCost: live.xp_cost, redeemedAt: live.redeemed_at } : null,
  };
}

/** Rewards in the shop (cheapest first) and those redeemed (most recent first). */
export async function listRewards(supabase: SupabaseClient): Promise<{ available: Reward[]; redeemed: Reward[] }> {
  const { data, error } = await supabase.from("rewards").select(COLUMNS).order("xp_cost").order("created_at");
  fail("read the shop", error);
  const all = ((data ?? []) as unknown as RewardRow[]).map(toReward);
  return {
    available: all.filter((r) => !r.redemption),
    redeemed: all.filter((r) => r.redemption).sort((a, b) => b.redemption!.redeemedAt.localeCompare(a.redemption!.redeemedAt)),
  };
}

export async function getReward(supabase: SupabaseClient, id: string): Promise<Reward | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await supabase.from("rewards").select(COLUMNS).eq("id", id).maybeSingle();
  fail("read the reward", error);
  return data ? toReward(data as unknown as RewardRow) : null;
}

/** The five tiers, cheapest first, made on first use. */
export async function listTiers(supabase: SupabaseClient): Promise<Tier[]> {
  const ensured = await supabase.rpc("ensure_reward_tiers");
  fail("set up the reward tiers", ensured.error);
  const { data, error } = await supabase.from("reward_tiers").select("id, key, name, xp_cost").order("position");
  fail("read the reward tiers", error);
  return ((data ?? []) as { id: string; key: TierKey; name: string; xp_cost: number }[]).map((t) => ({
    id: t.id,
    key: t.key,
    name: t.name,
    xpCost: t.xp_cost,
  }));
}

/** Renames or reprices a tier. Rewards on its shelf follow; redeemed ones and the ledger don't. */
export async function updateTier(supabase: SupabaseClient, id: string, input: { name: unknown; xpCost: unknown }): Promise<Result> {
  if (!UUID.test(id)) return { ok: false, error: "That tier doesn't exist." };
  const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 60) return { ok: false, error: "Give each tier a name (60 characters at most)." };
  const cost = parseXp(input.xpCost, { max: MAX_REWARD_COST });
  if (cost === null) return { ok: false, error: "A tier's cost is a whole number of XP, from 1 to 1,000,000." };
  const { data, error } = await supabase.from("reward_tiers").update({ name, xp_cost: cost }).eq("id", id).select("id");
  fail("save the tier", error);
  return data?.length ? { ok: true } : { ok: false, error: "That tier doesn't exist." };
}

export type RewardInput = { title?: unknown; tierId?: unknown; linkUrl?: unknown; imageUrl?: unknown };

export function cleanRewardInput(input: RewardInput): Result<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim() : "";
  if (!title) return { ok: false, error: "Give the reward a title." };
  if (title.length > 200) return { ok: false, error: "That title is too long (200 characters at most)." };
  out.title = title;
  const tierId = typeof input.tierId === "string" ? input.tierId.trim() : "";
  if (!UUID.test(tierId)) return { ok: false, error: "Choose a reward tier." };
  out.tier_id = tierId;
  const link = cleanUrl(input.linkUrl);
  if (link === undefined) return { ok: false, error: "The product link should start with https:// (or http://)." };
  out.link_url = link;
  const image = cleanUrl(input.imageUrl, { httpsOnly: true });
  if (image === undefined) return { ok: false, error: "The image link should start with https://." };
  out.image_url = image;
  return { ok: true, value: out };
}

export async function createReward(supabase: SupabaseClient, ownerId: string, input: RewardInput): Promise<Result<string>> {
  const cleaned = cleanRewardInput(input);
  if (!cleaned.ok) return cleaned;
  const { data, error } = await supabase
    .from("rewards")
    .insert({ owner_id: ownerId, ...cleaned.value })
    .select("id")
    .single();
  if (error?.code === "P0001") return { ok: false, error: error.message };
  fail("add the reward", error);
  return { ok: true, value: (data as { id: string }).id };
}

export async function updateReward(supabase: SupabaseClient, id: string, input: RewardInput): Promise<Result> {
  const cleaned = cleanRewardInput(input);
  if (!cleaned.ok) return cleaned;
  const { data, error } = await supabase.from("rewards").update(cleaned.value!).eq("id", id).select("id");
  if (error?.code === "P0001") return { ok: false, error: error.message };
  fail("save the reward", error);
  return data?.length ? { ok: true } : { ok: false, error: "That reward doesn't exist." };
}

/** Removes a reward from the shop. One with redemption history stays, for the ledger. */
export async function deleteReward(supabase: SupabaseClient, id: string): Promise<Result> {
  const reward = await getReward(supabase, id);
  if (!reward) return { ok: false, error: "That reward doesn't exist." };
  const { error } = await supabase.from("rewards").delete().eq("id", id);
  if (error?.code === "23503") return { ok: false, error: "This reward has been redeemed before, so it stays in your history." };
  fail("remove the reward", error);
  if (reward.imagePath) await supabase.storage.from(BUCKET).remove([reward.imagePath]);
  return { ok: true };
}

const MAX_IMAGE = 4 * 1024 * 1024;

/** Stores an uploaded image for a reward in private storage, replacing any earlier one. */
export async function setRewardImage(
  supabase: SupabaseClient,
  ownerId: string,
  id: string,
  file: { bytes: ArrayBuffer; type: string } | null,
): Promise<Result> {
  const reward = await getReward(supabase, id);
  if (!reward) return { ok: false, error: "That reward doesn't exist." };
  let path: string | null = null;
  if (file) {
    const type = file.type.split(";")[0].trim().toLowerCase();
    const ext = IMAGE_TYPES[type];
    if (!ext) return { ok: false, error: "That isn't a JPEG, PNG, WebP or GIF image." };
    if (!file.bytes.byteLength || file.bytes.byteLength > MAX_IMAGE) return { ok: false, error: "Images can be up to 4 MB." };
    const hash = createHash("sha256").update(new Uint8Array(file.bytes)).digest("hex").slice(0, 16);
    path = `${ownerId}/rewards/${id}/image-${hash}.${ext}`;
    const upload = await supabase.storage.from(BUCKET).upload(path, file.bytes, { contentType: type, upsert: true });
    fail("store the image", upload.error);
  }
  const { error } = await supabase.from("rewards").update({ image_path: path }).eq("id", id);
  fail("save the image", error);
  if (reward.imagePath && reward.imagePath !== path) await supabase.storage.from(BUCKET).remove([reward.imagePath]);
  return { ok: true };
}

/** Spends XP on a reward. redemptionId comes from the browser, so a retry spends once. */
export async function redeemReward(supabase: SupabaseClient, redemptionId: string, rewardId: string): Promise<Result> {
  if (!UUID.test(redemptionId) || !UUID.test(rewardId)) return { ok: false, error: "Reload the page and try again." };
  const { error } = await supabase.rpc("redeem_reward", { p_id: redemptionId, p_reward: rewardId });
  if (error?.code === "P0001") return { ok: false, error: error.message };
  fail("redeem the reward", error);
  return { ok: true };
}

/** Undoes a redemption: the XP comes back and the reward returns to the shop. */
export async function undoRedemption(supabase: SupabaseClient, redemptionId: string): Promise<Result> {
  if (!UUID.test(redemptionId)) return { ok: false, error: "That redemption doesn't exist." };
  const { error } = await supabase.rpc("undo_redemption", { p_id: redemptionId });
  if (error?.code === "P0001") return { ok: false, error: error.message };
  fail("undo the redemption", error);
  return { ok: true };
}
