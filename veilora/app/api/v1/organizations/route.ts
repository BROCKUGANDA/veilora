import type { NextRequest } from "next/server";
import { ApiError, ok, readJson, requireBytes32, requireString, requireTxHash, route, withIdempotency } from "@/lib/server/api";
import { resolveSession, organizationsForWallet } from "@/lib/server/authz";
import { verifyTx } from "@/lib/server/chain";
import { getOrganization, insertEvidence, insertOrganization, upsertMember, setSessionOrg } from "@/lib/server/repo";

export const GET = route(async (req: NextRequest) => {
  const session = resolveSession(req);
  return ok({ organizations: organizationsForWallet(session.wallet), activeOrgId: session.activeOrgId });
});

export const POST = route(async (req: NextRequest) => {
  const session = resolveSession(req);
  return withIdempotency(req, `wallet:${session.wallet}`, async () => {
    const body = await readJson<{ txHash?: unknown; orgId?: unknown; name?: unknown; kind?: unknown }>(req);
    const txHash = requireTxHash(body.txHash);
    const orgId = requireBytes32(body.orgId, "orgId");
    const name = requireString(body.name, "name", { min: 2, max: 100 });
    const kind = requireString(body.kind ?? "dao", "kind", { max: 60 });

    const verified = await verifyTx({
      txHash,
      contractName: "VeilOrganizationRegistry",
      eventName: "OrganizationRegistered",
      from: session.wallet as `0x${string}`,
      validate: (args) => {
        if (String(args.orgId).toLowerCase() !== orgId.toLowerCase()) {
          throw new ApiError(422, "validation_error", "OrganizationRegistered event orgId mismatch");
        }
        if (String(args.owner).toLowerCase() !== session.wallet.toLowerCase()) {
          throw new ApiError(422, "validation_error", "OrganizationRegistered event owner mismatch");
        }
      },
    });
    if (getOrganization(orgId)) throw new ApiError(409, "duplicate", "Organization already registered");

    insertOrganization({ id: orgId, name, kind, ownerWallet: session.wallet, txHash });
    upsertMember({ orgId, wallet: session.wallet, role: "Organization owner", displayName: name });
    setSessionOrg(session.tokenHash, orgId);
    insertEvidence({
      orgId,
      module: "organization",
      action: "organization.registered",
      actor: session.wallet,
      txHash,
      chainBlock: verified.blockNumber,
      logIndex: verified.logIndex,
      detail: name,
    });
    return { organization: { id: orgId, name, kind, ownerWallet: session.wallet, txHash }, activeOrgId: orgId };
  });
});
