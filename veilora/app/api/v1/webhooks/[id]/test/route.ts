import type { NextRequest } from "next/server";
import { ApiError, ok, readBody, requireString, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { getWebhook, insertDelivery, listDeliveries } from "@/lib/server/repo";
import { dispatchPendingDeliveries, signWebhookPayload, verifyWebhookSignature } from "@/lib/server/webhooks";
import { randomUUID } from "node:crypto";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const { body } = await readBody<{ orgId?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:developer.keys");
  const hook = getWebhook(auth.orgId, id);
  if (!hook) throw new ApiError(404, "not_found", "Webhook not found");
  const deliveryId = `wd_${randomUUID()}`;
  const payload = JSON.stringify({ id: deliveryId, event: "webhook.test", createdAt: new Date().toISOString(), data: { message: "VEILORA webhook test delivery" } });
  const sig = signWebhookPayload(hook.secret, payload);
  if (!verifyWebhookSignature(hook.secret, payload, sig)) throw new ApiError(500, "internal_error", "Signature self-check failed");
  insertDelivery({ id: deliveryId, webhookId: hook.id, event: "webhook.test", payloadJson: payload });
  await dispatchPendingDeliveries(5);
  const delivery = listDeliveries(hook.id, 10).find((d) => d.id === deliveryId);
  return ok({ delivery: delivery ?? null });
});
