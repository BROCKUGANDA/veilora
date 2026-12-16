/* Developer slice (sandbox demo): API keys and signed webhook placeholders. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions } from "../types";
import { validateText } from "../../hardening";

export function createDeveloperActions(ctx: ActionCtx): Pick<Actions,
  "createApiKey" | "revokeApiKey" | "addWebhook" | "toggleWebhook" | "deleteWebhook" | "testWebhook"
> {
  const createApiKey: Actions["createApiKey"] = (label, scopes) => {
    if (!ctx.requirePerm("act:developer.keys")) return "";
    const v = validateText(label, "Key label", { min: 2, max: 60 });
    if (!v.ok) { ctx.toast({ kind: "critical", title: "Key not created", body: v.error }); return ""; }
    const full = `vlk_sbx_${rid("key").slice(4)}${rid("k").slice(2)}`;
    const id = rid("k");
    ctx.commit((p) => ({
      ...p,
      apiKeys: [{
        id, label: label.trim(), masked: `${full.slice(0, 12)}••••••••${full.slice(-4)}`,
        createdAt: nowIso(), scopes, status: "active",
      }, ...p.apiKeys],
    }));
    ctx.audit("developer", ctx.currentUser().name, "apikey.created", `Sandbox API key "${label.trim()}" issued with scopes: ${scopes.join(", ")}. Sandbox keys are non-functional placeholders.`, "RESTRICTED");
    return full;
  };

  const revokeApiKey: Actions["revokeApiKey"] = (id) => {
    if (!ctx.requirePerm("act:developer.keys")) return;
    ctx.commit((p) => ({ ...p, apiKeys: p.apiKeys.map((k) => (k.id === id ? { ...k, status: "revoked" } : k)) }));
    ctx.audit("developer", ctx.currentUser().name, "apikey.revoked", `API key ${id} revoked prospectively.`, "RESTRICTED", id);
    ctx.toast({ kind: "warning", title: "Key revoked", body: "Requests with this key will fail immediately." });
  };

  const addWebhook: Actions["addWebhook"] = (url, events) => {
    if (!ctx.requirePerm("act:developer.keys")) return;
    let valid = false;
    try {
      const parsed = new URL(url.trim());
      valid = parsed.protocol === "https:";
    } catch {
      valid = false;
    }
    if (!valid) { ctx.toast({ kind: "critical", title: "Endpoint rejected", body: "Enter a valid https:// URL for the webhook endpoint." }); return; }
    const id = rid("wh");
    ctx.commit((p) => ({
      ...p,
      webhooks: [...p.webhooks, {
        id, url: url.trim(), events: events.length ? events : ["ping.test"], status: "active",
        secretMasked: `whsec_••••••••••••${Math.random().toString(16).slice(2, 6)}`, deliveries: [],
      }],
    }));
    ctx.audit("developer", ctx.currentUser().name, "webhook.created", `Endpoint ${url.trim()} subscribed to: ${events.join(", ") || "ping.test"}. Payloads are signed; consumers must be idempotent.`, "PUBLIC");
    ctx.toast({ kind: "success", title: "Webhook registered", body: "Signed payloads enabled; dedupe by delivery id." });
  };

  const toggleWebhook: Actions["toggleWebhook"] = (id) => {
    if (!ctx.requirePerm("act:developer.keys")) return;
    ctx.commit((p) => ({ ...p, webhooks: p.webhooks.map((w) => (w.id === id ? { ...w, status: w.status === "active" ? "paused" : "active" } : w)) }));
  };

  const deleteWebhook: Actions["deleteWebhook"] = (id) => {
    if (!ctx.requirePerm("act:developer.keys")) return;
    ctx.commit((p) => ({ ...p, webhooks: p.webhooks.filter((w) => w.id !== id) }));
    ctx.audit("developer", ctx.currentUser().name, "webhook.deleted", `Webhook ${id} removed.`, "PUBLIC", id);
  };

  const testWebhook: Actions["testWebhook"] = (id) => {
    if (!ctx.requirePerm("act:developer.keys")) return;
    ctx.commit((p) => ({
      ...p,
      webhooks: p.webhooks.map((w) => (w.id === id ? { ...w, deliveries: [{ id: rid("wd"), at: nowIso(), event: "ping.test", code: 200, ms: 120 + Math.floor(Math.random() * 160) }, ...w.deliveries] } : w)),
    }));
    ctx.toast({ kind: "success", title: "Test delivery sent (simulated)", body: "Delivery recorded with response code 200." });
  };

  return { createApiKey, revokeApiKey, addWebhook, toggleWebhook, deleteWebhook, testWebhook };
}
