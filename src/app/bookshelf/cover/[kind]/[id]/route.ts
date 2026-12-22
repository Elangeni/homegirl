import { COVERS, isId } from "@/lib/bookshelf/data";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// A book or series cover from private storage. Requires a session; row-level security
// decides whether the record (and so the path) is visible to this user.
export async function GET(_request: Request, ctx: RouteContext<"/bookshelf/cover/[kind]/[id]">) {
  const { kind, id } = await ctx.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return new Response("Not available", { status: 503 });
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new Response("Not signed in", { status: 401 });
  const table = kind === "book" ? "books" : kind === "series" ? "series" : null;
  if (!table || !isId(id)) return new Response("Not found", { status: 404 });

  const { data } = await supabase.from(table).select("cover_path").eq("id", id).maybeSingle();
  if (!data?.cover_path) return new Response("Not found", { status: 404 });
  const file = await supabase.storage.from(COVERS).download(data.cover_path);
  if (file.error || !file.data) return new Response("Not found", { status: 404 });
  return new Response(file.data, {
    headers: {
      "Content-Type": file.data.type || "application/octet-stream",
      "Cache-Control": "private, max-age=604800",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
