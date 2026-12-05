import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseConfig } from "@/lib/supabase/config";

// Routes reachable without a session. Everything else requires sign-in.
// /api/cron checks its own secret (CRON_SECRET) and never serves personal data.
// /api/cron checks the cron secret; /api/inbound checks the webhook signature.
const PUBLIC_PATHS = ["/sign-in", "/auth/confirm", "/api/cron", "/api/inbound"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function deny(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

/**
 * Refreshes the Supabase session cookie on every request and keeps every page
 * and API route behind sign-in. Fails closed when Supabase isn't configured.
 */
export async function proxy(request: NextRequest) {
  const config = getSupabaseConfig();
  const publicPath = isPublic(request.nextUrl.pathname);

  if (!config) return publicPath ? NextResponse.next() : deny(request);

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getClaims verifies the JWT, refreshing it first if it has expired.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && !publicPath) return deny(request);
  if (signedIn && request.nextUrl.pathname === "/sign-in") {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except framework assets, the icon set and the generic garment art.
    "/((?!_next/static|_next/image|icons/|garments/|favicon.ico|robots.txt).*)",
  ],
};
