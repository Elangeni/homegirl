import { BUCKET } from "@/lib/enrich/apply";
import { imagePaths, readAllTables, readTable, toCsv, EXPORT_TABLES } from "@/lib/export/tables";
import { ZipWriter, zipFiles } from "@/lib/export/zip";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 300;

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function attachment(name: string, type: string) {
  return { ...NO_STORE, "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"` };
}

/**
 * Downloads everything the owner has: ?what=json (one file, every table), csv (a zip
 * with one CSV per table) or images (a zip of every stored image).
 * Signed-in owner only; row-level security limits every read to the owner's rows.
 */
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return new Response("Not signed in", { status: 401, headers: NO_STORE });
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new Response("Not signed in", { status: 401, headers: NO_STORE });

  const what = new URL(request.url).searchParams.get("what");
  const now = new Date();
  const stamp = now.toISOString().slice(0, 10);

  if (what === "json") {
    const tables = await readAllTables(supabase);
    const body = JSON.stringify({ exportedAt: now.toISOString(), format: "homegirl-export/1", tables }, null, 2);
    return new Response(body, { headers: attachment(`homegirl-${stamp}.json`, "application/json; charset=utf-8") });
  }

  if (what === "csv") {
    const files = [];
    for (const t of EXPORT_TABLES) {
      const rows = await readTable(supabase, t);
      files.push({ name: `${t.name}.csv`, data: new TextEncoder().encode(toCsv(rows)) });
    }
    return new Response(zipFiles(files, now), { headers: attachment(`homegirl-${stamp}-csv.zip`, "application/zip") });
  }

  if (what === "images") {
    const read = (name: string) => readTable(supabase, EXPORT_TABLES.find((t) => t.name === name)!);
    const [assets, projects, rewards, books, series] = await Promise.all(["assets", "projects", "rewards", "books", "series"].map(read));
    const paths = imagePaths({ assets, projects, rewards, books, series });
    const zip = new ZipWriter(now);
    // Stream one image at a time so the whole archive never sits in memory.
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const missing: string[] = [];
        try {
          for (const p of paths) {
            const { data, error } = await supabase.storage.from(p.bucket ?? BUCKET).download(p.path);
            if (error || !data) {
              missing.push(p.name);
              continue;
            }
            controller.enqueue(zip.add(p.name, new Uint8Array(await data.arrayBuffer())));
          }
          if (missing.length) {
            const note = `These images couldn't be read from storage:\n${missing.join("\n")}\n`;
            controller.enqueue(zip.add("MISSING.txt", new TextEncoder().encode(note)));
          }
          controller.enqueue(zip.finish());
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return new Response(stream, { headers: attachment(`homegirl-${stamp}-images.zip`, "application/zip") });
  }

  return new Response("Choose json, csv or images.", { status: 400, headers: NO_STORE });
}
