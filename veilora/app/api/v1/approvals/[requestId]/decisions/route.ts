import type { NextRequest } from "next/server";
import { readBody, requireString, requireTxHash, route, withIdempotency } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { recordApprovalDecision } from "@/lib/server/sync";

interface Ctx {
  params: Promise<{ requestId: string }>;
}

export const POST = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { requestId } = await ctx.params;
  const chainRequestId = Number(requestId);
  const { raw, body } = await readBody<{ orgId?: unknown; txHash?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:approval.decide");
  return withIdempotency(
    req,
    auth.orgId,
    async () => {
      const approval = await recordApprovalDecision({
        orgId: auth.orgId,
        txHash: requireTxHash(body.txHash),
        wallet: auth.wallet as `0x${string}`,
      });
      if (approval.chain_request_id !== chainRequestId) throw new Error("Approval request route mismatch");
      return approval;
    },
    raw,
  );
});
