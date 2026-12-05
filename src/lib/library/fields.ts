/**
 * The pattern fields the owner can edit by hand, and how a typed value is cleaned
 * before it's saved. Pure, so the same rules apply on the page and in tests.
 *
 * A blank value is a real answer ("I know this is empty") for every field that may
 * be empty; name, designer and craft can't be blank.
 */
export type Craft = "sewing" | "knitting" | "crochet";

export type FieldKind = "text" | "long" | "url" | "choice";

export type FieldSpec = {
  field: EditableField;
  label: string;
  kind: FieldKind;
  required?: boolean;
  options?: readonly { value: string; label: string }[];
  /** Only shown for these crafts; every craft when absent. */
  crafts?: readonly Craft[];
};

export const CRAFTS: readonly { value: Craft; label: string }[] = [
  { value: "sewing", label: "Sewing" },
  { value: "knitting", label: "Knitting" },
  { value: "crochet", label: "Crochet" },
];

export const FIELDS = [
  { field: "name", label: "Name", kind: "text", required: true },
  { field: "designer", label: "Designer", kind: "text", required: true },
  { field: "craft", label: "Craft", kind: "choice", required: true, options: CRAFTS },
  { field: "pattern_number", label: "Pattern number", kind: "text" },
  { field: "category", label: "Category", kind: "text" },
  {
    field: "audience",
    label: "Audience",
    kind: "choice",
    options: [
      { value: "adult", label: "Adult" },
      { value: "kids", label: "Kids" },
    ],
  },
  { field: "size_range", label: "Size range", kind: "text" },
  { field: "product_url", label: "Product page", kind: "url" },
  { field: "description", label: "Description", kind: "long" },
  { field: "fabric_type", label: "Fabric type", kind: "text", crafts: ["sewing"] },
  { field: "suggested_fabrics", label: "Suggested fabrics", kind: "text", crafts: ["sewing"] },
  { field: "yarn_weight", label: "Yarn weight", kind: "text", crafts: ["knitting", "crochet"] },
  { field: "yardage", label: "Yardage", kind: "text", crafts: ["knitting", "crochet"] },
  { field: "gauge", label: "Gauge", kind: "text", crafts: ["knitting", "crochet"] },
  { field: "needle_sizes", label: "Needle sizes", kind: "text", crafts: ["knitting"] },
  { field: "hook_sizes", label: "Hook sizes", kind: "text", crafts: ["crochet"] },
] as const;

export type EditableField = (typeof FIELDS)[number]["field"];

const BY_FIELD = new Map<string, FieldSpec>((FIELDS as readonly FieldSpec[]).map((f) => [f.field, f]));

export function fieldSpec(field: string): FieldSpec | null {
  return BY_FIELD.get(field) ?? null;
}

export function fieldsFor(craft: Craft): FieldSpec[] {
  return (FIELDS as readonly FieldSpec[]).filter((f) => !f.crafts || f.crafts.includes(craft));
}

export type Cleaned = { ok: true; value: string | null } | { ok: false; error: string };

/** Trims, turns blank into null, and checks required fields, choices and links. */
export function cleanFieldValue(field: string, raw: unknown): Cleaned {
  const spec = fieldSpec(field);
  if (!spec) return { ok: false, error: "That field can't be edited." };
  const text = typeof raw === "string" ? (spec.kind === "long" ? raw.replace(/\r\n/g, "\n").trim() : raw.replace(/\s+/g, " ").trim()) : "";
  if (!text) return spec.required ? { ok: false, error: `${spec.label} can't be blank.` } : { ok: true, value: null };
  if (spec.options && !spec.options.some((o) => o.value === text)) return { ok: false, error: `Choose a ${spec.label.toLowerCase()}.` };
  if (spec.kind === "url") {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return { ok: false, error: "Paste a full link, starting with https://" };
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "Paste a web link, starting with https://" };
    return { ok: true, value: url.toString() };
  }
  return { ok: true, value: text };
}

/** Names typed one per line (bundle contents), cleaned and de-duplicated. */
export function parseNameList(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const name = line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim();
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      names.push(name);
    }
  }
  return names;
}
