/**
 * A read-only Ravelry API client for the owner's own account ("Basic Auth: personal
 * account access"). Only GET requests are made; the key could do more, so nothing
 * here ever writes. Requests are spaced out and a refusal is reported, never retried
 * in a loop.
 */
import type { RavelryPattern, Volume } from "./types";

export const RAVELRY_API = "https://api.ravelry.com";
const MIN_GAP_MS = 1000;
const TIMEOUT_MS = 20_000;

export type RavelryCredentials = { accessKey: string; personalKey: string; username: string };

/** Credentials from the environment, or null while Ravelry isn't set up. */
export function ravelryCredentialsFromEnv(env: NodeJS.ProcessEnv = process.env): RavelryCredentials | null {
  const accessKey = env.RAVELRY_API_USERNAME?.trim();
  const personalKey = env.RAVELRY_API_PASSWORD?.trim();
  const username = env.RAVELRY_USERNAME?.trim();
  return accessKey && personalKey && username ? { accessKey, personalKey, username } : null;
}

export class RavelryError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Library types Ravelry lets you search by; PDFs only appear in your own library. */
export const LIBRARY_TYPES = ["pdf", "pattern", "booklet", "book", "magazine"] as const;
export type LibraryType = (typeof LIBRARY_TYPES)[number];

type Paginator = { page: number; page_count: number; last_page?: number; results?: number };

export class RavelryClient {
  private last = 0;
  private readonly credentials: RavelryCredentials;
  private readonly fetchImpl: typeof fetch;
  private readonly gapMs: number;

  constructor(credentials: RavelryCredentials, fetchImpl: typeof fetch = fetch, gapMs = MIN_GAP_MS) {
    this.credentials = credentials;
    this.fetchImpl = fetchImpl;
    this.gapMs = gapMs;
  }

  get username() {
    return this.credentials.username;
  }

  async get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    const wait = this.last + this.gapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    const url = new URL(path, RAVELRY_API);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const auth = Buffer.from(`${this.credentials.accessKey}:${this.credentials.personalKey}`).toString("base64");
    const response = await this.fetchImpl(url, {
      headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (response.status === 401 || response.status === 403) {
      throw new RavelryError(response.status, `Ravelry refused the API key (${response.status}). Check the three RAVELRY_ settings.`);
    }
    if (response.status === 429) throw new RavelryError(429, "Ravelry asked us to slow down (429); the rest waits for the next run.");
    if (!response.ok) throw new RavelryError(response.status, `Ravelry answered ${response.status} for ${url.pathname}.`);
    return (await response.json()) as T;
  }

  /** Every volume of one type in the owner's library, all pages. */
  async libraryVolumes(type: LibraryType): Promise<Volume[]> {
    const volumes: Volume[] = [];
    for (let page = 1; page <= 100; page++) {
      const result = await this.get<{ volumes: Volume[]; paginator: Paginator }>(
        `/people/${encodeURIComponent(this.username)}/library/search.json`,
        { type, sort: "added", page, page_size: 100 },
      );
      volumes.push(...(result.volumes ?? []));
      if (!result.paginator || page >= result.paginator.page_count) break;
    }
    return volumes;
  }

  /** The pattern IDs in a book, magazine or booklet. */
  async sourcePatternIds(patternSourceId: number): Promise<number[]> {
    const ids: number[] = [];
    for (let page = 1; page <= 20; page++) {
      const result = await this.get<{ patterns: { id: number }[]; paginator?: Paginator }>(
        `/pattern_sources/${patternSourceId}/patterns.json`,
        { page, page_size: 100 },
      );
      ids.push(...(result.patterns ?? []).map((p) => p.id));
      if (!result.paginator || page >= result.paginator.page_count) break;
    }
    return ids;
  }

  /** Full pattern records, 50 per request. */
  async patterns(ids: number[]): Promise<Map<number, RavelryPattern>> {
    const out = new Map<number, RavelryPattern>();
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const result = await this.get<{ patterns: Record<string, RavelryPattern> }>("/patterns.json", { ids: batch.join(" ") });
      for (const p of Object.values(result.patterns ?? {})) out.set(p.id, p);
    }
    return out;
  }
}
