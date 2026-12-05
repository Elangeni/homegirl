import { BUCKET } from "@/lib/enrich/apply";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Serves a stored pattern image to the signed-in owner only. The bucket is private and
 * row-level security limits assets to the owner; nothing here is cacheable by others.
 */
export async function GET(_request: Request, ctx: RouteContext<"/images/[id]">) {
  const { id } = await ctx.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return new Response("Not signed in", { status: 401 });
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new Response("Not signed in", { status: 401 });

  const { data: asset } = await supabase.from("assets").select("storage_path").eq("id", id).maybeSingle();
  if (!asset) return new Response("Not found", { status: 404 });
  const { data: file, error } = await supabase.storage.from(BUCKET).download(asset.storage_path as string);
  if (error || !file) return new Response("Not found", { status: 404 });

  return new Response(file, {
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      // Images never change at a given ID (keyed by content hash), but stay private.
      "Cache-Control": "private, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
