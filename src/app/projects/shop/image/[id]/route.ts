import { BUCKET } from "@/lib/enrich/apply";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// A reward's uploaded image from private storage. Requires a session; row-level security
// decides whether the reward (and so the path) is visible to this user.
export async function GET(_request: Request, ctx: RouteContext<"/projects/shop/image/[id]">) {
  const { id } = await ctx.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return new Response("Not available", { status: 503 });
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new Response("Not signed in", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });

  const { data: reward } = await supabase.from("rewards").select("image_path").eq("id", id).maybeSingle();
  if (!reward?.image_path) return new Response("Not found", { status: 404 });
  const file = await supabase.storage.from(BUCKET).download(reward.image_path);
  if (file.error || !file.data) return new Response("Not found", { status: 404 });
  return new Response(file.data, {
    headers: {
      "Content-Type": file.data.type || "application/octet-stream",
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
