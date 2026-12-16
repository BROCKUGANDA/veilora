import type { NextRequest } from "next/server";
import { ok, readBody, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { removeWebhook, setWebhookEnabled } from "@/lib/server/webhooks";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const PATCH = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { body } = await readBody<{ orgId?: unknown; active?: unknown }>(req);
  const orgId = typeof body.orgId === "string" ? body.orgId : req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:developer.keys");
  setWebhookEnabled(auth.orgId, id, Boolean(body.active));
  return ok({ updated: true });
});

export const DELETE = route<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:developer.keys");
  removeWebhook(auth.orgId, id);
  return ok({ deleted: true });
});
