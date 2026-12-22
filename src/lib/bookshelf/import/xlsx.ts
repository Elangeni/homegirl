/**
 * Reads the cells of an .xlsx workbook as text, without a dependency: a zip of XML files.
 * Only values are read. Formulas give their last calculated value; macros, links and
 * formatting are ignored. Sizes are capped so a crafted file can't exhaust memory.
 */
import { inflateRawSync } from "node:zlib";

export type Sheet = { name: string; rows: string[][] };

const MAX_UNPACKED = 60 * 1024 * 1024;
const MAX_ROWS = 20_000;
const MAX_COLUMNS = 200;

function unzip(file: Uint8Array): Map<string, () => string> {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let end = file.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That file isn’t a readable .xlsx workbook.");
  const entries = new Map<string, () => string>();
  let at = v.getUint32(end + 16, true);
  let budget = MAX_UNPACKED;
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error("That workbook is damaged.");
    const method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(file.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, () => {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const packed = file.subarray(start, start + size);
      if (method !== 0 && method !== 8) throw new Error("That workbook uses a compression this can’t read.");
      let data: Uint8Array;
      try {
        data = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: Math.max(1, budget) });
      } catch {
        throw new Error("That workbook is damaged or too large to read.");
      }
      budget -= data.length;
      return new TextDecoder().decode(data);
    });
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return entries;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (NAMED[e] ?? all),
  );
/** Excel escapes control characters such as a carriage return as _x000D_. */
const cellText = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => decode(m[1] ?? "")).join("").replace(/_x000D_/g, "").replace(/\r\n?/g, "\n");
const attr = (tag: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return m ? decode(m[1]) : null;
};
/** Some writers prefix every element (<x:row>); plain names are easier to read. */
const plain = (xml: string) => xml.replace(/<(\/?)[a-z]\w*:(?=\w)/gi, "<$1");

export function serialToDate(serial: number, date1904 = false): string | null {
  const days = Math.floor(serial) + (date1904 ? 1462 : 0);
  if (days < 1 || days > 2_958_465) return null;
  // Excel believes 1900 was a leap year, so serials before March 1900 are one day off.
  const d = new Date(Date.UTC(1899, 11, days < 60 ? 31 : 30) + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Which cell styles show a date. */
function dateStyles(xml: string): Set<number> {
  const custom = new Set(
    [...xml.matchAll(/<numFmt\b([^>]*)\/?>/g)]
      .filter((m) => /[ymd]/i.test((attr(m[1], "formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "").replace(/am\/pm/gi, "")))
      .filter((m) => /[yd]/i.test((attr(m[1], "formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")))
      .map((m) => Number(attr(m[1], "numFmtId"))),
  );
  const xfs = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(xml)?.[0] ?? "";
  const dates = new Set<number>();
  [...xfs.matchAll(/<xf\b([^>]*)>/g)].forEach((m, i) => {
    const id = Number(attr(m[1], "numFmtId") ?? 0);
    if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58) || custom.has(id)) dates.add(i);
  });
  return dates;
}

const columnIndex = (ref: string) => [.../^[A-Z]+/.exec(ref)![0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export function readXlsx(file: Uint8Array): Sheet[] {
  const files = unzip(file);
  const read = (name: string) => {
    const f = files.get(name.replace(/^\//, ""));
    return f ? plain(f()) : "";
  };
  const workbook = read("xl/workbook.xml");
  if (!workbook) throw new Error("That file isn’t a readable .xlsx workbook.");
  const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(workbook);
  const targets = new Map([...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b([^>]*)>/g)].map((m) => [attr(m[1], "Id"), attr(m[1], "Target") ?? ""]));
  const strings = [...read("xl/sharedStrings.xml").matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => cellText(m[1] ?? ""));
  const dates = dateStyles(read("xl/styles.xml"));

  return [...workbook.matchAll(/<sheet\b([^>]*)>/g)].map((m) => {
    const target = targets.get(attr(m[1], "r:id")) ?? "";
    const xml = target ? read(target.startsWith("/") ? target : `xl/${target}`) : "";
    const rows: string[][] = [];
    let nextRow = 0;
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const at = Number(attr(r[1], "r") ?? nextRow + 1) - 1;
      nextRow = at + 1;
      if (at >= MAX_ROWS) throw new Error(`Sheets can have up to ${MAX_ROWS.toLocaleString("en-US")} rows.`);
      const cells: string[] = [];
      let nextColumn = 0;
      for (const c of (r[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1], "r");
        const col = ref && /^[A-Z]/.test(ref) ? columnIndex(ref) : nextColumn;
        nextColumn = col + 1;
        if (col >= MAX_COLUMNS) continue;
        const type = attr(c[1], "t");
        const body = c[2] ?? "";
        const raw = decode(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
        let value = raw;
        if (type === "s") value = strings[Number(raw)] ?? "";
        else if (type === "inlineStr") value = cellText(body);
        else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
        else if (type === "e") value = "";
        else if (type !== "str" && raw !== "") {
          const n = Number(raw);
          // 15 digits drops floating-point dust such as 4.500000000000001.
          value = dates.has(Number(attr(c[1], "s") ?? -1)) ? (serialToDate(n, date1904) ?? raw) : Number.isFinite(n) ? String(Number(n.toPrecision(15))) : raw;
        }
        cells[col] = value;
      }
      while (rows.length < at) rows.push([]);
      rows[at] = Array.from(cells, (x) => x ?? "");
    }
    return { name: attr(m[1], "name") ?? "Sheet", rows };
  });
}
