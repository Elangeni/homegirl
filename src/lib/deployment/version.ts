/**
 * Which deployment this code came from. Inlined at build time (see next.config.ts),
 * so a page loaded from an old deployment keeps its old value while
 * /api/version on the live deployment reports the new one.
 */
export const DEPLOYMENT_ID = process.env.NEXT_PUBLIC_DEPLOYMENT_ID ?? "";

/** True only when both sides are known and differ. Unknown never triggers a reload. */
export function isNewDeployment(current: string, latest: unknown): boolean {
  return Boolean(current) && typeof latest === "string" && latest.length > 0 && latest !== current;
}
