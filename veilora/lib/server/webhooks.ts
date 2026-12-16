/* Signed webhooks with HMAC-SHA256, bounded exponential backoff and dead-letter status. */
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  deleteWebhook,
  getWebhook,
  getWebhookById,
  insertDelivery,
  insertWebhook,
  listDeliveries,
  listDueDeliveries,
  listWebhooks,
  setWebhookActive,
  updateDelivery,
  type WebhookRow,
} from "./repo";
import { ApiError } from "./api";
import { log } from "./log";

export const MAX_WEBHOOK_ATTEMPTS = 5;

export function signWebhookPayload(secret: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export function verifyWebhookSignature(secret: string, body: string, header: string): boolean {
  const expected = signWebhookPayload(secret, body);
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function validateWebhookUrl(urlInput: string): string {
  let url: URL;
  try {
    url = new URL(urlInput);
  } catch {
    throw new ApiError(422, "validation_error", "Webhook URL is invalid");
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) {
    throw new ApiError(422, "validation_error", "Webhook URL must use https://");
  }
  return url.toString();
}

export interface WebhookPublic {
  id: string;
  url: string;
  events: string[];
  secretMasked: string;
  active: boolean;
  createdAt: string;
  deliveries: { id: string; event: string; status: string; attempts: number; lastError: string | null; createdAt: string }[];
}

function maskSecret(secret: string): string {
  return `whsec_…${secret.slice(-4)}`;
}

function toPublic(row: WebhookRow): WebhookPublic {
  return {
    id: row.id,
    url: row.url,
    events: JSON.parse(row.events_json) as string[],
    secretMasked: maskSecret(row.secret),
    active: row.active === 1,
    createdAt: row.created_at,
    deliveries: listDeliveries(row.id, 10).map((d) => ({
      id: d.id,
      event: d.event,
      status: d.status,
      attempts: d.attempts,
      lastError: d.last_error,
      createdAt: d.created_at,
    })),
  };
}

export function createWebhookRecord(orgId: string, urlInput: string, eventsInput: string[]): { webhook: WebhookPublic; secret: string } {
  const url = validateWebhookUrl(urlInput);
  if (!Array.isArray(eventsInput) || eventsInput.length === 0) throw new ApiError(422, "validation_error", "At least one event subscription is required");
  const events = eventsInput.filter((e) => typeof e === "string" && e.length > 0 && e.length <= 80);
  if (events.length === 0) throw new ApiError(422, "validation_error", "Invalid event names");
  const secret = `whsec_${randomBytes(24).toString("hex")}`;
  const id = `wh_${randomUUID()}`;
  insertWebhook({ id, orgId, url, events, secret });
  const row = getWebhook(orgId, id)!;
  return { webhook: toPublic(row), secret };
}

export function listWebhooksPublic(orgId: string): WebhookPublic[] {
  return listWebhooks(orgId).map(toPublic);
}

export function setWebhookEnabled(orgId: string, id: string, active: boolean): void {
  if (!setWebhookActive(orgId, id, active)) throw new ApiError(404, "not_found", "Webhook not found");
}

export function removeWebhook(orgId: string, id: string): void {
  if (!deleteWebhook(orgId, id)) throw new ApiError(404, "not_found", "Webhook not found");
}

/** Queues deliveries for every active webhook subscribed to `event`. */
export function emitEvent(orgId: string, event: string, payload: Record<string, unknown>): number {
  let queued = 0;
  for (const hook of listWebhooks(orgId)) {
    if (hook.active !== 1) continue;
    const events = JSON.parse(hook.events_json) as string[];
    if (!events.includes(event)) continue;
    const deliveryId = `wd_${randomUUID()}`;
    const body = JSON.stringify({ id: deliveryId, event, createdAt: new Date().toISOString(), data: payload });
    insertDelivery({ id: deliveryId, webhookId: hook.id, event, payloadJson: body });
    queued += 1;
  }
  return queued;
}

export async function dispatchPendingDeliveries(limit = 20): Promise<{ attempted: number; delivered: number }> {
  const due = listDueDeliveries(new Date().toISOString(), limit);
  let delivered = 0;
  for (const d of due) {
    const hook = getWebhookById(d.webhook_id);
    if (!hook || hook.active !== 1) {
      updateDelivery(d.id, { status: "dead", last_error: "webhook removed or inactive" });
      continue;
    }
    const attempts = d.attempts + 1;
    try {
      const signature = signWebhookPayload(hook.secret, d.payload_json);
      const res = await fetch(hook.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-veilora-event": d.event,
          "x-veilora-delivery": d.id,
          "x-veilora-signature": signature,
        },
        body: d.payload_json,
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      updateDelivery(d.id, { status: "delivered", attempts, last_error: null, next_attempt_at: null });
      delivered += 1;
    } catch (err) {
      const message = String((err as Error)?.message ?? err).slice(0, 300);
      if (attempts >= MAX_WEBHOOK_ATTEMPTS) {
        updateDelivery(d.id, { status: "dead", attempts, last_error: message });
      } else {
        const delayMs = Math.min(300_000, 5_000 * 2 ** attempts);
        updateDelivery(d.id, {
          status: "retrying",
          attempts,
          last_error: message,
          next_attempt_at: new Date(Date.now() + delayMs).toISOString(),
        });
      }
    }
  }
  return { attempted: due.length, delivered };
}

export async function dispatchSafely(): Promise<void> {
  try {
    await dispatchPendingDeliveries();
  } catch (err) {
    log("warn", { msg: "webhook dispatch failed", error: String((err as Error)?.message ?? err) });
  }
}
