import { DEPLOYMENT_ID } from "@/lib/deployment/version";

// Reports which deployment is live. Behind sign-in like every API route (see src/proxy.ts).
// Each deployment answers with its own ID, so prerendering this is fine.
export function GET() {
  return Response.json({ deploymentId: DEPLOYMENT_ID }, { headers: { "Cache-Control": "no-store" } });
}
