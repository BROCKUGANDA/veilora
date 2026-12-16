import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { revokeApiKey } from "@/lib/server/repo";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:developer.keys");
  const revoked = revokeApiKey(auth.orgId, id);
  if (!revoked) return ok({ revoked: false });
  return ok({ revoked: true });
});
