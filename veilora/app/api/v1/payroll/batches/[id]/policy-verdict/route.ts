import type { NextRequest } from "next/server";
import { readBody, requireString, requireTxHash, route, withIdempotency } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { recordPolicyVerdict } from "@/lib/server/sync";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const POST = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const chainBatchId = Number(id);
  const { raw, body } = await readBody<{ orgId?: unknown; txHash?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:payroll.encrypt");
  return withIdempotency(
    req,
    auth.orgId,
    async () => {
      const txHash = requireTxHash(body.txHash);
      const batch = await recordPolicyVerdict({ orgId: auth.orgId, txHash, wallet: auth.wallet as `0x${string}` });
      if (Number(batch.chain_batch_id) !== chainBatchId) {
        // The verified event batchId is authoritative; surface mismatch loudly if URL and event disagree.
        throw new Error("Batch route mismatch");
      }
      return batch;
    },
    raw,
  );
});
