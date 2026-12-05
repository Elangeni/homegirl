/**
 * Deterministic normalization used for matching keys. Must match
 * public.normalize_key() in supabase/migrations exactly: lowercase, turn every
 * run of non [a-z0-9] characters into one space, trim; empty becomes null.
 */
export function normalizeKey(value: string | null | undefined): string | null {
  const normalized = (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized === "" ? null : normalized;
}
