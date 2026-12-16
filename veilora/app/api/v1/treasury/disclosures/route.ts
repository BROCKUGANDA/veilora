import type { NextRequest } from "next/server";
import {
  ApiError,
  ok,
  readBody,
  requireAddress,
  requireString,
  requireTxHash,
  route,
  withIdempotency,
} from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { verifyTx } from "@/lib/server/chain";
import { addDisclosure, insertEvidence, listDisclosures } from "@/lib/server/repo";
import { emitEvent } from "@/lib/server/webhooks";

export const GET = route(async (req: NextRequest) => {
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "view:treasury");
  return ok({ disclosures: listDisclosures(auth.orgId) });
});

export const POST = route(async (req: NextRequest) => {
  const { raw, body } = await readBody<{ orgId?: unknown; txHash?: unknown; grantee?: unknown; scope?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:disclosure.grant");
  return withIdempotency(
    req,
    auth.orgId,
    async () => {
      const txHash = requireTxHash(body.txHash);
      const grantee = requireAddress(body.grantee, "grantee");
      const scope = body.scope ? requireString(body.scope, "scope", { max: 120 }) : "treasury_record";
      const verified = await verifyTx({
        txHash,
        contractName: "VeilConfidentialTreasury",
        eventName: "DisclosureGranted",
        from: auth.wallet as `0x${string}`,
        validate: (args) => {
          if (String(args.orgId).toLowerCase() !== auth.orgId.toLowerCase()) throw new ApiError(422, "validation_error", "DisclosureGranted orgId mismatch");
          if (String(args.grantee).toLowerCase() !== grantee.toLowerCase()) throw new ApiError(422, "validation_error", "DisclosureGranted grantee mismatch");
        },
      });
      const expiresTs = Number(verified.args.expiresAt ?? 0);
      const expiresAt = expiresTs > 0 ? new Date(expiresTs * 1000).toISOString() : null;
      const disclosure = addDisclosure({ orgId: auth.orgId, granteeWallet: grantee, scope, expiresAt, txHash });
      insertEvidence({
        orgId: auth.orgId,
        module: "treasury",
        action: "disclosure.granted",
        actor: auth.wallet,
        classification: "RESTRICTED",
        txHash,
        chainBlock: verified.blockNumber,
        logIndex: verified.logIndex,
        detail: `Treasury record ACL granted to ${grantee}${expiresAt ? ` until ${expiresAt}` : ""} (prospective only)`,
      });
      emitEvent(auth.orgId, "disclosure.granted", { scope, granteeWallet: grantee, txHash });
      return disclosure;
    },
    raw,
  );
});
