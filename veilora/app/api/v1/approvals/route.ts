import type { NextRequest } from "next/server";
import { ApiError, ok, route } from "@/lib/server/api";
import { requireApiScope, requireOrgSession, resolveAuth } from "@/lib/server/authz";
import { listApprovals, listDecisions } from "@/lib/server/repo";

export const GET = route(async (req: NextRequest) => {
  const orgIdParam = req.nextUrl.searchParams.get("orgId");
  const auth = resolveAuth(req, orgIdParam);
  if (!auth.orgId) throw new ApiError(422, "validation_error", "orgId is required or select an active organization");
  if (auth.kind === "api_key") requireApiScope(auth, "payroll:read");
  else requireOrgSession(req, auth.orgId);
  const approvals = listApprovals(auth.orgId).map((a) => ({ ...a, decisions: listDecisions(a.id) }));
  return ok({ approvals });
});
