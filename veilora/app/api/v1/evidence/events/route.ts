import type { NextRequest } from "next/server";
import { ApiError, ok, route } from "@/lib/server/api";
import { requireApiScope, requireOrgSession, resolveAuth } from "@/lib/server/authz";
import { listEvidence } from "@/lib/server/repo";

export const GET = route(async (req: NextRequest) => {
  const sp = req.nextUrl.searchParams;
  const orgIdParam = sp.get("orgId");
  const auth = resolveAuth(req, orgIdParam);
  if (!auth.orgId) throw new ApiError(422, "validation_error", "orgId is required or select an active organization");
  if (auth.kind === "api_key") requireApiScope(auth, "evidence:read");
  else requireOrgSession(req, auth.orgId);
  const limitRaw = Number(sp.get("limit") ?? "50");
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;
  const cursorRaw = sp.get("cursor");
  const cursor = cursorRaw && /^\d+$/.test(cursorRaw) ? Number(cursorRaw) : undefined;
  const events = listEvidence(auth.orgId, {
    module: sp.get("module") ?? undefined,
    classification: sp.get("classification") ?? undefined,
    q: sp.get("q") ?? undefined,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    limit,
    cursor,
  });
  const nextCursor = events.length === limit ? events[events.length - 1]?.id ?? null : null;
  return ok({ events, nextCursor });
});
