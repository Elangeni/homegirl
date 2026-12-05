import type { CopyFormat } from "../../seed/plan";

const PATTERN_CUE = /\bpatterns?\b|\bpdf\b|digital|download|print[- ]at[- ]home|projector|copy ?shop|\ba0\b/i;
const NOT_PATTERN_CUE =
  /\bfabric\b|\byards?\b|\bmetres?\b|\bmeters?\b|\bnotions?\b|\bthread\b|\bzipper\b|\bbuttons?\b|gift ?card|\binterfacing\b|\belastic\b|\bshipping\b|\bgift wrap|\bsnaps?\b|\brivets?\b|\byarn\b|\bskeins?\b/i;
const PAPER = /\bpaper\b|\bprinted\b(?! at home)|\bprint pattern\b|\bhard ?copy\b|\bprinted pattern\b/i;
const PDF = /\bpdf\b|digital|download|print[- ]at[- ]home|projector|copy ?shop|\ba0\b|instant/i;

/** Formats a title or variant states; null when it says neither. */
export function formatsFrom(...texts: (string | null)[]): CopyFormat[] | null {
  const text = texts.filter(Boolean).join(" ");
  const out: CopyFormat[] = [];
  if (PDF.test(text)) out.push("pdf");
  if (PAPER.test(text)) out.push("paper");
  return out.length ? out : null;
}

/** Is this line a pattern? Clear "no" cues win, then pattern cues; otherwise unknown. */
export function patternLikelihood(title: string, variant: string | null): boolean | null {
  const text = `${title} ${variant ?? ""}`;
  if (NOT_PATTERN_CUE.test(text) && !/\bpattern\b/i.test(title)) return false;
  if (PATTERN_CUE.test(text)) return true;
  return null;
}

export function money(text: string | null | undefined): number | null {
  if (/^\s*free\s*$/i.test(text ?? "")) return 0;
  const m = (text ?? "").replace(/,/g, "").match(/(-?\d+(?:\.\d{1,2})?)/);
  return m ? Number(m[1]) : null;
}
