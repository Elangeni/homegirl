/**
 * Reads a private Google Sheet as a service account the owner has shared it with. Read-only:
 * the only permission asked for is spreadsheets.readonly, and only the Sheets API is called.
 */
import { createSign } from "node:crypto";

export type Account = { email: string; key: string };
export type Tab = { tabId: number; name: string; rows: string[][] };
export type Spreadsheet = { spreadsheetId: string; title: string; tabs: Tab[] };

/** A problem the owner can do something about, in words for them. */
export class SheetError extends Error {}

const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://sheets.googleapis.com/v4/spreadsheets";
const MAX_ROWS = 20_000;
const MAX_TABS = 30;

/** GOOGLE_SERVICE_ACCOUNT_KEY holds the JSON key file's contents. Null when it's missing or unreadable. */
export function accountFromEnv(value: string | undefined = process.env.GOOGLE_SERVICE_ACCOUNT_KEY): Account | null {
  if (!value?.trim()) return null;
  try {
    const { client_email: email, private_key: key } = JSON.parse(value) as Record<string, unknown>;
    return typeof email === "string" && typeof key === "string" ? { email, key: key.replace(/\\n/g, "\n") } : null;
  } catch {
    return null;
  }
}

/** The spreadsheet's id, from a link copied out of the address bar. */
export function parseSheetLink(link: string): string | null {
  const m = /^(?:https?:\/\/)?docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,200})(?:[/?#]|$)/.exec(link.trim());
  return m?.[1] ?? null;
}

const encode = (value: string | Buffer) => Buffer.from(value).toString("base64url");

async function call(url: string, init: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new SheetError("Google Sheets didn’t answer. Try again in a little while.");
  }
  return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
}

async function accessToken(account: Account, now = Date.now()): Promise<string> {
  const seconds = Math.floor(now / 1000);
  const unsigned = `${encode(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${encode(JSON.stringify({ iss: account.email, scope: SCOPE, aud: TOKEN_URL, iat: seconds, exp: seconds + 3600 }))}`;
  let signature: Buffer;
  try {
    signature = createSign("RSA-SHA256").update(unsigned).sign(account.key);
  } catch {
    throw new SheetError("Homegirl’s Google key isn’t readable. Check GOOGLE_SERVICE_ACCOUNT_KEY.");
  }
  const { status, body } = await call(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${encode(signature)}` }),
  });
  if (typeof body.access_token === "string") return body.access_token;
  if (status >= 500 || status === 429) throw new SheetError("Google Sheets didn’t answer. Try again in a little while.");
  throw new SheetError("Google didn’t accept Homegirl’s key. It may have been deleted; check GOOGLE_SERVICE_ACCOUNT_KEY.");
}

function explain(status: number, body: Record<string, unknown>, account: Account): SheetError {
  const said = JSON.stringify(body);
  if (/SERVICE_DISABLED|has not been used in project/.test(said)) return new SheetError("The Google Sheets API is switched off for Homegirl’s Google project. Turn it on in the Google Cloud console, wait a minute, and try again.");
  if (status === 403) return new SheetError(`Homegirl can’t see that sheet. In Google Sheets, choose Share and add ${account.email} as a Viewer.`);
  if (status === 404) return new SheetError("Google can’t find that sheet. It may have been deleted, or the link may be incomplete.");
  if (status === 400) return new SheetError("Google couldn’t read that file. If it’s an Excel file in Drive, open it and choose File → Save as Google Sheets, then use the new link.");
  return new SheetError("Google Sheets didn’t answer. Try again in a little while.");
}

/** Every page, or the ones wanted. Cells arrive as they look in the sheet. */
export async function readSpreadsheet(account: Account, spreadsheetId: string, wanted: (tab: { tabId: number; name: string }) => boolean = () => true): Promise<Spreadsheet> {
  const headers = { Authorization: `Bearer ${await accessToken(account)}` };
  const get = async (path: string) => {
    const { status, body } = await call(`${API}/${encodeURIComponent(spreadsheetId)}${path}`, { headers });
    if (status !== 200) throw explain(status, body, account);
    return body;
  };
  const about = (await get("?fields=properties.title,sheets.properties(sheetId,title,sheetType)")) as {
    properties?: { title?: string };
    sheets?: { properties: { sheetId?: number; title: string; sheetType?: string } }[];
  };
  const tabs = (about.sheets ?? [])
    .map((s) => ({ tabId: s.properties.sheetId ?? 0, name: s.properties.title, grid: (s.properties.sheetType ?? "GRID") === "GRID" }))
    .filter((t) => t.grid && wanted(t))
    .slice(0, MAX_TABS);
  if (!tabs.length) throw new SheetError("The page with your books isn’t in that spreadsheet any more. Choose it again under Change settings.");
  const query = new URLSearchParams({ majorDimension: "ROWS", valueRenderOption: "FORMATTED_VALUE" });
  for (const t of tabs) query.append("ranges", `'${t.name.replace(/'/g, "''")}'`);
  const { valueRanges = [] } = (await get(`/values:batchGet?${query}`)) as { valueRanges?: { values?: unknown[][] }[] };
  return {
    spreadsheetId,
    title: about.properties?.title ?? "Google Sheet",
    // Ranges come back in the order they were asked for.
    tabs: tabs.map((t, i) => ({ tabId: t.tabId, name: t.name, rows: (valueRanges[i]?.values ?? []).slice(0, MAX_ROWS).map((r) => r.map((c) => String(c ?? ""))) })),
  };
}
