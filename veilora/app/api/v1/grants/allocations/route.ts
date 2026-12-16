import type { NextRequest } from "next/server";
import { ok, readBody, requireString, requireTxHash, route, withIdempotency } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { listGrantAllocations } from "@/lib/server/repo";
import { recordGrantRequested } from "@/lib/server/sync";
import { dispatchSafely } from "@/lib/server/webhooks";

export const GET = route(async (req: NextRequest) => {
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "view:grants");
  return ok({ allocations: listGrantAllocations(auth.orgId) });
});

export const POST = route(async (req: NextRequest) => {
  const { raw, body } = await readBody<{ orgId?: unknown; txHash?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:grants.review");
  return withIdempotency(
    req,
    auth.orgId,
    async () => {
      const allocation = await recordGrantRequested({ orgId: auth.orgId, txHash: requireTxHash(body.txHash), wallet: auth.wallet as `0x${string}` });
      void dispatchSafely();
      return allocation;
    },
    raw,
  );
});
