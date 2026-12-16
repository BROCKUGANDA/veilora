import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/server/api";
import { organizationsForWallet, requireOrgSession } from "@/lib/server/authz";
import { setSessionOrg } from "@/lib/server/repo";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const POST = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const auth = requireOrgSession(req, id);
  if (auth.tokenHash) setSessionOrg(auth.tokenHash, id);
  return ok({ activeOrgId: id, organizations: organizationsForWallet(auth.wallet!) });
});
