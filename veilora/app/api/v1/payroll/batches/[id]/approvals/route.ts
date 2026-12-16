import type { NextRequest } from "next/server";
import { readBody, requireString, requireTxHash, route, withIdempotency } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { recordApprovalDecision } from "@/lib/server/sync";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req: NextRequest) => {
  const { raw, body } = await readBody<{ orgId?: unknown; txHash?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:approval.decide");
  return withIdempotency(
    req,
    auth.orgId,
    async () => recordApprovalDecision({ orgId: auth.orgId, txHash: requireTxHash(body.txHash), wallet: auth.wallet as `0x${string}` }),
    raw,
  );
});
