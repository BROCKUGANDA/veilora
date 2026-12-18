import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { applySecurityHeaders } from "@/lib/server/security";

/**
 * VEILORA edge middleware.
 *
 * 1. Refuse admin-style URLs (/admin, /api/admin, /wp-admin, /dashboard,
 *    /backoffice, ...) with a plain 404 so probes cannot reach or discover an
 *    administration surface. Normalises percent/double encoding, backslashes,
 *    duplicate slashes and trailing dots/spaces before matching.
 * 2. Live administrative routes (/live/developer, /live/organization) require
 *    the HttpOnly SIWE session cookie. Without it visitors are redirected to
 *    /live onboarding; API handlers still perform full session/RBAC checks.
 */

const ADMIN_SEGMENT =
  /(^|\/)(admin|administrator|adminpanel|admin-panel|admin_console|_admin|superadmin|wp-admin|wp-login\.php|phpmyadmin|pma|cpanel|xmlrpc\.php|dashboard|backoffice|back-office|controlpanel|control-panel)(\/|$)/;

const PROTECTED_LIVE_ADMIN = /^\/live\/(developer|organization)(\/|$)/;

const SESSION_COOKIE = "veilora_session";

function normalizePathname(pathname: string): string {
  let decoded = pathname;
  for (let depth = 0; depth < 3; depth += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return (
    decoded
      .replace(/\\/g, "/")
      .replace(/\/{2,}/g, "/")
      .split("/")
      .map((segment) => segment.replace(/[.\s]+$/g, ""))
      .join("/")
      .toLowerCase()
      .replace(/\/+$/, "") || "/"
  );
}

function isAdminPath(pathname: string): boolean {
  const path = normalizePathname(pathname);
  if (path === "/admin" || path.startsWith("/admin/")) return true;
  if (path === "/api/admin" || path.startsWith("/api/admin/")) return true;
  return ADMIN_SEGMENT.test(path);
}

function notFound(): NextResponse {
  const res = new NextResponse("Not Found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store, max-age=0" },
  });
  applySecurityHeaders(res.headers);
  return res;
}

export function middleware(request: NextRequest) {
  const path = normalizePathname(request.nextUrl.pathname);

  if (isAdminPath(path)) return notFound();

  if (PROTECTED_LIVE_ADMIN.test(path)) {
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    if (!session) {
      const url = request.nextUrl.clone();
      url.pathname = "/live";
      url.search = "";
      url.searchParams.set("next", request.nextUrl.pathname);
      const redirect = NextResponse.redirect(url);
      applySecurityHeaders(redirect.headers);
      return redirect;
    }
  }

  const res = NextResponse.next();
  applySecurityHeaders(res.headers);
  return res;
}

export const config = {
  runtime: "nodejs",
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|videos/).*)",
  ],
};
