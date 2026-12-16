import { NextResponse, type NextRequest } from "next/server";
import { ok, route, ApiError } from "@/lib/server/api";
import { destroySession, getSessionFromRequest, SESSION_COOKIE, cookieOptions } from "@/lib/server/auth";
import { organizationsForWallet } from "@/lib/server/authz";

export const GET = route(async (req: NextRequest) => {
  const session = getSessionFromRequest(req);
  if (!session) return ok({ wallet: null, organizations: [], activeOrgId: null });
  const organizations = organizationsForWallet(session.wallet);
  const activeOrgId =
    organizations.find((o) => o.id === session.activeOrgId)?.id ?? organizations[0]?.id ?? null;
  return ok({ wallet: session.wallet, organizations, activeOrgId });
});

export const DELETE = route(async (req: NextRequest) => {
  const session = getSessionFromRequest(req);
  if (!session) throw new ApiError(401, "unauthenticated", "No active session");
  destroySession(session.tokenHash);
  const res = NextResponse.json({ data: { signedOut: true }, sim: false });
  res.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(0), maxAge: 0 });
  return res;
});
