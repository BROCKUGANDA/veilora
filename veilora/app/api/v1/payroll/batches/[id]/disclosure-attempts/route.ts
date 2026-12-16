import type { NextRequest } from "next/server";
import { ApiError, ok, readBody, requireString, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { recordDisclosureDenied } from "@/lib/server/sync";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req: NextRequest) => {
  const { body } = await readBody<{ orgId?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "view:payroll");
  const batchId = Number(req.nextUrl.pathname.split("/").slice(-3)[0]);
  if (!Number.isInteger(batchId) || batchId <= 0) throw new ApiError(422, "validation_error", "Invalid batch id");
  await recordDisclosureDenied({ orgId: auth.orgId, batchId, wallet: auth.wallet as `0x${string}` });
  return ok({ recorded: true });
});
