import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXPORT_TABLES, imagePaths, toCsv } from "./tables";
import { crc32, zipFiles } from "./zip";

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("zipFiles", () => {
  it("writes an archive that unzip can read back exactly", () => {
    const dir = mkdtempSync(join(tmpdir(), "homegirl-zip-"));
    const image = new Uint8Array(5000).map((_, i) => (i * 37) % 256);
    const zip = zipFiles([
      { name: "patterns.csv", data: new TextEncoder().encode("id,name\r\n1,Café ☕\r\n") },
      { name: "patterns/abc-cover.jpg", data: image },
      { name: "empty.csv", data: new Uint8Array() },
    ]);
    writeFileSync(join(dir, "out.zip"), zip);
    execFileSync("unzip", ["-q", "-t", join(dir, "out.zip")]);
    execFileSync("unzip", ["-q", join(dir, "out.zip"), "-d", join(dir, "x")]);
    expect(readFileSync(join(dir, "x", "patterns.csv"), "utf8")).toContain("Café ☕");
    expect(new Uint8Array(readFileSync(join(dir, "x", "patterns", "abc-cover.jpg")))).toEqual(image);
    expect(readdirSync(join(dir, "x")).sort()).toEqual(["empty.csv", "patterns", "patterns.csv"]);
  });

  it("refuses duplicate names", () => {
    const a = { name: "a.csv", data: new Uint8Array([1]) };
    expect(() => zipFiles([a, a])).toThrow(/Duplicate/);
  });
});

describe("toCsv", () => {
  it("quotes, escapes, serialises objects and blanks nulls", () => {
    const csv = toCsv([
      { id: 1, name: 'Say "hi", ok', notes: "line one\nline two", meta: { a: 1 }, blank: null },
      { id: 2, name: "Plain", extra: true },
    ]);
    expect(csv).toBe(
      'id,name,notes,meta,blank,extra\r\n1,"Say ""hi"", ok","line one\nline two","{""a"":1}",,\r\n2,Plain,,,,true\r\n',
    );
  });

  it("neutralises spreadsheet formulas", () => {
    expect(toCsv([{ v: "=HYPERLINK(1)" }, { v: "-3" }])).toBe("v\r\n'=HYPERLINK(1)\r\n'-3\r\n");
  });

  it("writes a header even with no rows", () => {
    expect(toCsv([], ["id", "name"])).toBe("id,name\r\n");
  });
});

describe("EXPORT_TABLES", () => {
  it("covers every table in the migrations", () => {
    const dir = join(process.cwd(), "supabase", "migrations");
    const created = readdirSync(dir)
      .flatMap((f) => [...readFileSync(join(dir, f), "utf8").matchAll(/create table public\.(\w+)/g)].map((m) => m[1]))
      .sort();
    expect(EXPORT_TABLES.map((t) => t.name).sort()).toEqual(created);
  });
});

describe("imagePaths", () => {
  it("lists pattern images and project photos once each", () => {
    const paths = imagePaths({
      assets: [
        { id: "a1", pattern_id: "p1", storage_path: "o/p1/cover-1.jpg" },
        { id: "a2", pattern_id: "p1", storage_path: "o/p1/cover-1.jpg" },
      ],
      projects: [
        { id: "j1", image_path: "o/projects/j1/image-2.png" },
        { id: "j2", image_path: null },
      ],
    });
    expect(paths).toEqual([
      { path: "o/p1/cover-1.jpg", name: "patterns/p1-cover-1.jpg" },
      { path: "o/projects/j1/image-2.png", name: "projects/j1-image-2.png" },
    ]);
  });
});
