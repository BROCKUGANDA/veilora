import type { NextRequest } from "next/server";
import { ok, readJson, requireAddress, requireString, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { addContributor, listContributors } from "@/lib/server/repo";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const GET = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  requireOrgSession(req, id);
  return ok({ contributors: listContributors(id) });
});

export const POST = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const auth = requireOrgSession(req, id);
  requirePerm(auth, "act:payroll.create");
  const body = await readJson<{ name?: unknown; team?: unknown; wallet?: unknown }>(req);
  const name = requireString(body.name, "name", { min: 2, max: 80 });
  const team = body.team ? requireString(body.team, "team", { max: 60 }) : "Unassigned";
  const wallet = requireAddress(body.wallet, "wallet");
  const contributor = addContributor(id, { name, team, wallet });
  return ok({ contributor });
});
