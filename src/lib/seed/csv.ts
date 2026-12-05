/**
 * Minimal RFC 4180 CSV reader: quoted fields, doubled quotes, commas and line
 * breaks inside quotes, CRLF or LF, and a leading byte-order mark.
 * Dependency-free so it runs in tests, scripts and Server Actions alike.
 */
export function parseCsv(text: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop blank lines.
  return rows.filter((r) => r.some((value) => value.trim() !== ""));
}

/** Rows as objects keyed by the header row (trimmed, lowercased). */
export function parseCsvRecords(text: string): { header: string[]; records: Record<string, string>[] } {
  const [headerRow, ...body] = parseCsv(text);
  if (!headerRow) return { header: [], records: [] };
  const header = headerRow.map((h) => h.trim().toLowerCase());
  const records = body.map((values) =>
    Object.fromEntries(header.map((name, index) => [name, (values[index] ?? "").trim()])),
  );
  return { header, records };
}
