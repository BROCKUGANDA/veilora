import type { NextRequest } from "next/server";
import { ApiError, ok, route } from "@/lib/server/api";
import { requireApiScope, requireOrgSession, requirePerm, resolveAuth } from "@/lib/server/authz";
import { getBatchDetail } from "@/lib/server/sync";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const GET = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const chainBatchId = Number(id);
  if (!Number.isInteger(chainBatchId) || chainBatchId <= 0) throw new ApiError(422, "validation_error", "Invalid batch id");
  const orgIdParam = req.nextUrl.searchParams.get("orgId");
  const auth = resolveAuth(req, orgIdParam);
  if (!auth.orgId) throw new ApiError(422, "validation_error", "orgId is required or select an active organization");
  if (auth.kind === "api_key") requireApiScope(auth, "payroll:read");
  else requirePerm(auth, "view:payroll");
  return ok({ batch: getBatchDetail(auth.orgId, chainBatchId) });
});

export type { Ctx as BatchRouteContext };
