import type { NextRequest } from "next/server";
import { ApiError, readBody, requireAddress, requireString, requireTxHash, route, withIdempotency } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { recordBatchDisclosure } from "@/lib/server/sync";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req: NextRequest) => {
  const { raw, body } = await readBody<{ orgId?: unknown; txHash?: unknown; granteeWallet?: unknown; expiresAt?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:disclosure.grant");
  return withIdempotency(
    req,
    auth.orgId,
    async () => {
      let expiresAt: string | null = null;
      if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== "") {
        const d = new Date(String(body.expiresAt));
        if (Number.isNaN(d.getTime()) || d.getTime() < Date.now()) throw new ApiError(422, "validation_error", "expiresAt must be a future ISO date");
        expiresAt = d.toISOString();
      }
      return recordBatchDisclosure({
        orgId: auth.orgId,
        txHash: requireTxHash(body.txHash),
        wallet: auth.wallet as `0x${string}`,
        granteeWallet: requireAddress(body.granteeWallet, "granteeWallet"),
        expiresAt,
      });
    },
    raw,
  );
});
