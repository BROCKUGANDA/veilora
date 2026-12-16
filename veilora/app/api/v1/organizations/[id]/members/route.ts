import type { NextRequest } from "next/server";
import { ApiError, ok, readJson, requireAddress, requireString, requireTxHash, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { verifyTx } from "@/lib/server/chain";
import { ALL_ROLE_NAMES, ONCHAIN_ROLE_BY_ROLE } from "@/lib/chain/roles";
import type { Role } from "@/lib/types";
import { insertEvidence, listMembers, upsertMember } from "@/lib/server/repo";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const GET = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  requireOrgSession(req, id);
  return ok({ members: listMembers(id) });
});

export const POST = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const auth = requireOrgSession(req, id);
  requirePerm(auth, "act:org.manage");
  const body = await readJson<{ wallet?: unknown; role?: unknown; txHash?: unknown; displayName?: unknown }>(req);
  const wallet = requireAddress(body.wallet, "wallet");
  const role = requireString(body.role, "role") as Role;
  if (!ALL_ROLE_NAMES.includes(role)) throw new ApiError(422, "validation_error", "Unknown role");
  if (role === "Organization owner") {
    throw new ApiError(422, "validation_error", "Transfer ownership on-chain via transferOwnership; single owner per organization");
  }
  const displayName = body.displayName ? requireString(body.displayName, "displayName", { max: 80 }) : null;
  const requiredHash = ONCHAIN_ROLE_BY_ROLE[role]?.hash;
  if (requiredHash) {
    const txHash = requireTxHash(body.txHash);
    await verifyTx({
      txHash,
      contractName: "VeilOrganizationRegistry",
      eventName: "RoleGranted",
      from: auth.wallet as `0x${string}`,
      validate: (args) => {
        if (String(args.orgId).toLowerCase() !== id.toLowerCase()) throw new ApiError(422, "validation_error", "RoleGranted orgId mismatch");
        if (String(args.account).toLowerCase() !== wallet.toLowerCase()) throw new ApiError(422, "validation_error", "RoleGranted account mismatch");
        if (String(args.role).toLowerCase() !== requiredHash.toLowerCase()) throw new ApiError(422, "validation_error", "RoleGranted role mismatch");
      },
    });
    insertEvidence({ orgId: id, module: "organization", action: "role.granted", actor: auth.wallet, txHash, detail: `${wallet} → ${role}` });
  }
  const member = upsertMember({ orgId: id, wallet, role, displayName });
  return ok({ member });
});
