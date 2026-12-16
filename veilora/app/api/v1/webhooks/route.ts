import type { NextRequest } from "next/server";
import { ok, readBody, requireString, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { createWebhookRecord, listWebhooksPublic } from "@/lib/server/webhooks";

export const GET = route(async (req: NextRequest) => {
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:developer.keys");
  return ok({ webhooks: listWebhooksPublic(auth.orgId) });
});

export const POST = route(async (req: NextRequest) => {
  const { body } = await readBody<{ orgId?: unknown; url?: unknown; events?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:developer.keys");
  const url = requireString(body.url, "url", { max: 500 });
  const events = Array.isArray(body.events) ? body.events.filter((e): e is string => typeof e === "string") : [];
  const created = createWebhookRecord(auth.orgId, url, events);
  return ok(created);
});
