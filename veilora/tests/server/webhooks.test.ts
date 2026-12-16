import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { ApiError, rateLimit, withIdempotency } from "@/lib/server/api";
import { resetDbForTests } from "@/lib/server/db";
import { insertOrganization, insertDelivery, listDeliveries } from "@/lib/server/repo";
import {
  createWebhookRecord,
  dispatchPendingDeliveries,
  emitEvent,
  signWebhookPayload,
  verifyWebhookSignature,
  MAX_WEBHOOK_ATTEMPTS,
} from "@/lib/server/webhooks";

function makePost(body: unknown, key?: string): NextRequest {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key) headers["idempotency-key"] = key;
  return new NextRequest("http://localhost:3000/api/v1/test", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("API helpers, idempotency and rate limiting", () => {
  beforeEach(() => {
    resetDbForTests(":memory:");
    insertOrganization({ id: "0xorg", name: "Org", kind: "dao", ownerWallet: "0xowner" });
  });

  it("caches idempotent responses and rejects conflicting bodies", async () => {
    let calls = 0;
    const handler = async () => {
      calls += 1;
      return { ok: true, call: calls };
    };

    const first = await withIdempotency(makePost({ a: 1 }, "idem-key-0001"), "0xorg", handler);
    expect(first.status).toBe(200);
    const body1 = (await first.json()) as { data: { call: number } };
    expect(body1.data.call).toBe(1);

    const second = await withIdempotency(makePost({ a: 1 }, "idem-key-0001"), "0xorg", handler);
    const body2 = (await second.json()) as { data: { call: number } };
    expect(body2.data.call).toBe(1);
    expect(calls).toBe(1);

    await expect(withIdempotency(makePost({ a: 2 }, "idem-key-0001"), "0xorg", handler)).rejects.toMatchObject({
      status: 409,
      code: "idempotency_conflict",
    });
    await expect(withIdempotency(makePost({ a: 1 }), "0xorg", handler)).rejects.toMatchObject({ status: 422 });
  });

  it("rate limits per key and reports retry-after", () => {
    rateLimit("unit-key", 2);
    rateLimit("unit-key", 2);
    try {
      rateLimit("unit-key", 2);
      throw new Error("expected rate limit");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(429);
      expect((err as ApiError).retryAfterSec).toBeGreaterThan(0);
    }
  });
});

describe("signed webhooks", () => {
  beforeEach(() => {
    resetDbForTests(":memory:");
    insertOrganization({ id: "0xorg", name: "Org", kind: "dao", ownerWallet: "0xowner" });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("signs deliveries with HMAC-SHA256 and marks them delivered", async () => {
    const { webhook, secret } = createWebhookRecord("0xorg", "https://hooks.example.test/veilora", ["payroll.batch.settled"]);
    expect(webhook.secretMasked).not.toContain(secret.slice(4, 20));
    expect(verifyWebhookSignature(secret, "body", signWebhookPayload(secret, "body"))).toBe(true);
    expect(verifyWebhookSignature(secret, "body", "sha256=deadbeef")).toBe(false);

    expect(emitEvent("0xorg", "payroll.batch.settled", { batch: 1 })).toBe(1);
    expect(emitEvent("0xorg", "unsubscribed.event", {})).toBe(0);

    const fetchMock = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await dispatchPendingDeliveries();
    expect(result.delivered).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    const sentBody = String(init.body);
    expect(headers["x-veilora-event"]).toBe("payroll.batch.settled");
    expect(verifyWebhookSignature(secret, sentBody, headers["x-veilora-signature"])).toBe(true);
    expect(listDeliveries(webhook.id)[0].status).toBe("delivered");
  });

  it("retries failures with backoff and dead-letters after max attempts", async () => {
    const { webhook } = createWebhookRecord("0xorg", "https://hooks.example.test/fail", ["approval.decided"]);
    emitEvent("0xorg", "approval.decided", { requestId: 1 });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await dispatchPendingDeliveries();
    let delivery = listDeliveries(webhook.id)[0];
    expect(delivery.status).toBe("retrying");
    expect(delivery.attempts).toBe(1);
    expect(delivery.next_attempt_at).toBeTruthy();

    // Fast-forward retries by clearing the backoff timestamp.
    for (let i = 1; i < MAX_WEBHOOK_ATTEMPTS; i++) {
      const { updateDelivery } = await import("@/lib/server/repo");
      updateDelivery(delivery.id, { next_attempt_at: null });
      await dispatchPendingDeliveries();
      delivery = listDeliveries(webhook.id)[0];
    }
    expect(delivery.status).toBe("dead");
    expect(delivery.attempts).toBe(MAX_WEBHOOK_ATTEMPTS);
    expect(delivery.last_error).toContain("network down");
  });

  it("rejects non-https webhook URLs and empty subscriptions", () => {
    expect(() => createWebhookRecord("0xorg", "http://evil.example/x", ["a"])).toThrow();
    expect(() => createWebhookRecord("0xorg", "https://ok.example/x", [])).toThrow();
  });
});

function unusedDeliveryImport(): typeof insertDelivery {
  return insertDelivery;
}
void unusedDeliveryImport;
