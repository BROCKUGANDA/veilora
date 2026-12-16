import type { NextRequest } from "next/server";
import { ApiError, ok, readJson, requireTxHash, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { verifyTx } from "@/lib/server/chain";
import { insertEvidence } from "@/lib/server/repo";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const POST = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const auth = requireOrgSession(req, id);
  requirePerm(auth, "act:security.pause");
  const body = await readJson<{ txHash?: unknown; paused?: unknown }>(req);
  const txHash = requireTxHash(body.txHash);
  const paused = Boolean(body.paused);
  const verified = await verifyTx({
    txHash,
    contractName: "VeilOrganizationRegistry",
    eventName: "OrganizationPausedChanged",
    from: auth.wallet as `0x${string}`,
    validate: (args) => {
      if (String(args.orgId).toLowerCase() !== id.toLowerCase()) throw new ApiError(422, "validation_error", "OrganizationPausedChanged orgId mismatch");
      if (Boolean(args.paused) !== paused) throw new ApiError(422, "validation_error", "OrganizationPausedChanged paused flag mismatch");
    },
  });
  insertEvidence({
    orgId: id,
    module: "security",
    action: paused ? "organization.paused" : "organization.resumed",
    actor: auth.wallet,
    classification: "RESTRICTED",
    txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
  });
  return ok({ paused });
});
