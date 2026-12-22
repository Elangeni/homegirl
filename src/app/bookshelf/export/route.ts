import { BOOKSHELF_TABLES, bookshelfTables, readingLog } from "@/lib/bookshelf/export";
import { COVERS, loadShelf } from "@/lib/bookshelf/data";
import { imagePaths, toCsv } from "@/lib/export/tables";
import { ZipWriter, zipFiles } from "@/lib/export/zip";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 300;

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const attachment = (name: string, type: string) => ({ ...NO_STORE, "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"` });

/**
 * Downloads the bookshelf: ?what=log (one CSV row per reading), json (everything, with ids
 * so relationships survive), csv (a zip, one CSV per table) or covers (a zip of images).
 * Signed-in owner only; row-level security limits every read to the owner's rows.
 */
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: claims } = supabase ? await supabase.auth.getClaims() : { data: null };
  if (!supabase || !claims?.claims?.sub) return new Response("Not signed in", { status: 401, headers: NO_STORE });

  const what = new URL(request.url).searchParams.get("what");
  const now = new Date();
  const stamp = now.toISOString().slice(0, 10);

  if (what === "log") {
    // The byte-order mark tells spreadsheet apps the file is UTF-8.
    const body = `\ufeff${readingLog(await loadShelf(supabase, { words: true }))}`;
    return new Response(body, { headers: attachment(`bookshelf-${stamp}.csv`, "text/csv; charset=utf-8") });
  }
  if (what === "json") {
    const tables = await bookshelfTables(supabase);
    const body = JSON.stringify({ exportedAt: now.toISOString(), format: "bookshelf-export/1", tables }, null, 2);
    return new Response(body, { headers: attachment(`bookshelf-${stamp}.json`, "application/json; charset=utf-8") });
  }
  if (what === "csv") {
    const tables = await bookshelfTables(supabase);
    const files = BOOKSHELF_TABLES.map((name) => ({ name: `${name}.csv`, data: new TextEncoder().encode(toCsv(tables[name])) }));
    return new Response(zipFiles(files, now), { headers: attachment(`bookshelf-${stamp}-csv.zip`, "application/zip") });
  }
  if (what === "covers") {
    const { books, series } = await bookshelfTables(supabase);
    const paths = imagePaths({ books, series });
    const zip = new ZipWriter(now);
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const missing: string[] = [];
        try {
          for (const p of paths) {
            const { data, error } = await supabase.storage.from(COVERS).download(p.path);
            if (error || !data) missing.push(p.name);
            else controller.enqueue(zip.add(p.name, new Uint8Array(await data.arrayBuffer())));
          }
          if (missing.length) controller.enqueue(zip.add("MISSING.txt", new TextEncoder().encode(`These covers couldn't be read from storage:\n${missing.join("\n")}\n`)));
          controller.enqueue(zip.finish());
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
    });
    return new Response(stream, { headers: attachment(`bookshelf-${stamp}-covers.zip`, "application/zip") });
  }
  return new Response("Choose log, json, csv or covers.", { status: 400, headers: NO_STORE });
}
