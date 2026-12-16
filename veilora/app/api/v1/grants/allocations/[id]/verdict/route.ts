import type { NextRequest } from "next/server";
import { ApiError, readBody, requireString, requireTxHash, route, withIdempotency } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { recordGrantVerdict } from "@/lib/server/sync";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const grantId = Number(id);
  if (!Number.isInteger(grantId) || grantId <= 0) throw new ApiError(422, "validation_error", "Invalid grant id");
  const { raw, body } = await readBody<{ orgId?: unknown; txHash?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:grants.review");
  return withIdempotency(
    req,
    auth.orgId,
    async () => recordGrantVerdict({ orgId: auth.orgId, grantId, txHash: requireTxHash(body.txHash), wallet: auth.wallet as `0x${string}` }),
    raw,
  );
});
