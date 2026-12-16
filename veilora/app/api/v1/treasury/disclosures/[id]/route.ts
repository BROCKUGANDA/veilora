import type { NextRequest } from "next/server";
import { ApiError, ok, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { insertEvidence, listDisclosures, revokeDisclosure } from "@/lib/server/repo";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const DELETE = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) throw new ApiError(422, "validation_error", "Invalid disclosure id");
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:disclosure.grant");
  const target = listDisclosures(auth.orgId).find((d) => d.id === numericId);
  if (!target) throw new ApiError(404, "not_found", "Disclosure not found");
  const revoked = revokeDisclosure(auth.orgId, numericId);
  if (!revoked) throw new ApiError(409, "duplicate", "Disclosure already revoked");
  insertEvidence({
    orgId: auth.orgId,
    module: "treasury",
    action: "disclosure.revoked",
    actor: auth.wallet,
    classification: "RESTRICTED",
    detail: `Disclosure #${numericId} marked revoked in governance ledger — ACL grants cannot be recalled retroactively (already-disclosed values remain known)`,
  });
  return ok({ revoked: true, note: "Prospective governance revocation only; cryptographic ACL grants are not retroactively revocable." });
});
