/**
 * Polite fetching for enrichment: an honest user agent, each site's robots rules,
 * a minimum gap between requests to the same host, and timeouts. A site that
 * refuses (403/401/429) is reported as blocked, never worked around.
 */
import { isAllowed, parseRobots, type RobotsRules } from "./robots";

export const USER_AGENT = "HomegirlEnricher/0.1 (personal pattern library; respects robots.txt)";
const MIN_GAP_MS = 1500;
const TIMEOUT_MS = 20_000;

export type FetchOutcome =
  | { ok: true; url: string; status: number; contentType: string; body: ArrayBuffer }
  | { ok: false; url: string; reason: "blocked" | "robots" | "not_found" | "error"; detail: string };

export class PoliteFetcher {
  private robots = new Map<string, Promise<RobotsRules>>();
  private lastRequest = new Map<string, number>();

  private readonly fetchImpl: typeof fetch;
  private readonly gapMs: number;

  // Plain fields rather than parameter properties, so scripts can run this file with Node's type stripping.
  constructor(fetchImpl: typeof fetch = fetch, gapMs = MIN_GAP_MS) {
    this.fetchImpl = fetchImpl;
    this.gapMs = gapMs;
  }

  private async wait(host: string) {
    const last = this.lastRequest.get(host) ?? 0;
    const delay = last + this.gapMs - Date.now();
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    this.lastRequest.set(host, Date.now());
  }

  private async raw(url: string, accept: string): Promise<Response> {
    const host = new URL(url).host;
    await this.wait(host);
    return this.fetchImpl(url, {
      headers: { "User-Agent": USER_AGENT, Accept: accept },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  }

  private rulesFor(origin: string): Promise<RobotsRules> {
    let rules = this.robots.get(origin);
    if (!rules) {
      rules = this.raw(`${origin}/robots.txt`, "text/plain")
        .then(async (r) => {
          // A site that refuses even robots.txt refuses us everywhere.
          if (r.status === 401 || r.status === 403) return { allow: [], disallow: ["/"] };
          return r.ok ? parseRobots(await r.text(), USER_AGENT) : { allow: [], disallow: [] };
        })
        .catch(() => ({ allow: [], disallow: [] }));
      this.robots.set(origin, rules);
    }
    return rules;
  }

  async get(url: string, accept = "*/*"): Promise<FetchOutcome> {
    const parsed = new URL(url);
    const rules = await this.rulesFor(parsed.origin);
    if (!isAllowed(rules, parsed.pathname + parsed.search)) {
      return { ok: false, url, reason: "robots", detail: `${parsed.host} doesn't allow automated requests here.` };
    }
    try {
      const response = await this.raw(url, accept);
      if ([401, 403, 429].includes(response.status)) {
        return { ok: false, url, reason: "blocked", detail: `${parsed.host} refused the request (${response.status}).` };
      }
      if (response.status === 404 || response.status === 410) {
        return { ok: false, url, reason: "not_found", detail: `Not found (${response.status}).` };
      }
      if (!response.ok) return { ok: false, url, reason: "error", detail: `HTTP ${response.status}.` };
      return {
        ok: true,
        url: response.url || url,
        status: response.status,
        contentType: response.headers.get("content-type") ?? "",
        body: await response.arrayBuffer(),
      };
    } catch (error) {
      return { ok: false, url, reason: "error", detail: error instanceof Error ? error.message : String(error) };
    }
  }

  async text(url: string, accept = "text/html,application/xhtml+xml") {
    const r = await this.get(url, accept);
    return r.ok ? { ...r, text: new TextDecoder().decode(r.body) } : r;
  }

  async json<T>(url: string) {
    const r = await this.get(url, "application/json");
    if (!r.ok) return r;
    try {
      return { ...r, json: JSON.parse(new TextDecoder().decode(r.body)) as T };
    } catch {
      return { ok: false as const, url, reason: "error" as const, detail: "The response wasn't JSON." };
    }
  }
}
