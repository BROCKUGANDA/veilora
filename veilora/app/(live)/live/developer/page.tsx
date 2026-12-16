"use client";
/* Live developer platform: org-scoped API keys, HMAC-signed webhooks, and deployment manifest reference. */
import { useCallback, useEffect, useState } from "react";
import { useLive } from "@/lib/live/useLive";
import { liveApi, type LiveApiKey, type LiveWebhook } from "@/lib/live/api";
import { DEPLOYMENT, type ContractName } from "@/lib/chain/deployment";
import { shortHex } from "@/lib/live/chain";
import { Badge, Card, Empty, Field, PageHead } from "@/components/ui";
import { Notice, OrgGate } from "@/components/live/LiveBits";

const SCOPES = ["payroll:read", "treasury:read", "evidence:read", "webhooks:write"];
const EVENTS = [
  "payroll.batch.created", "payroll.policy.verdict", "approval.requested", "approval.decided",
  "payroll.batch.confirmed", "disclosure.granted", "payroll.decryption_denied",
  "grant.program.created", "grant.requested", "grant.disbursed", "webhook.test",
];

export default function LiveDeveloperPage() {
  const l = useLive();
  const orgId = l.activeOrg?.id ?? "";
  const sessionWallet = l.session?.wallet ?? null;

  const [keys, setKeys] = useState<LiveApiKey[]>([]);
  const [webhooks, setWebhooks] = useState<LiveWebhook[]>([]);
  const [keyLabel, setKeyLabel] = useState("Automation integration");
  const [keyScopes, setKeyScopes] = useState<string[]>(["payroll:read", "evidence:read"]);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [whUrl, setWhUrl] = useState("");
  const [whEvents, setWhEvents] = useState<string[]>(["payroll.batch.created", "approval.requested"]);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!orgId || !sessionWallet) return;
    setLoading(true);
    try {
      const q = `orgId=${encodeURIComponent(orgId)}`;
      const [k, w] = await Promise.all([
        liveApi<{ apiKeys: LiveApiKey[] }>(`/api/v1/api-keys?${q}`),
        liveApi<{ webhooks: LiveWebhook[] }>(`/api/v1/webhooks?${q}`),
      ]);
      setKeys(k.apiKeys);
      setWebhooks(w.webhooks);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load developer configuration");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionWallet]);

  useEffect(() => { void load(); }, [load]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setError(null); setOk(null);
    setBusy(label);
    try {
      const msg = await fn();
      if (msg) setOk(msg);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(m.length > 400 ? `${m.slice(0, 400)}…` : m);
    } finally {
      setBusy(null);
    }
  };

  const createKey = () => run("createKey", async () => {
    const res = await liveApi<{ apiKey: LiveApiKey; key: string }>("/api/v1/api-keys", { json: { orgId, label: keyLabel.trim(), scopes: keyScopes } });
    setRevealedKey(res.key);
    await load();
    return "API key created — copy it now; it is stored only as a SHA-256 hash server-side.";
  });

  const revokeKey = (k: LiveApiKey) => run("revokeKey", async () => {
    await liveApi(`/api/v1/api-keys/${encodeURIComponent(k.id)}?orgId=${encodeURIComponent(orgId)}`, { method: "DELETE" });
    await load();
    return `API key "${k.label}" revoked prospectively.`;
  });

  const createWebhook = () => run("createWebhook", async () => {
    const res = await liveApi<{ webhook: LiveWebhook; secret: string }>("/api/v1/webhooks", { json: { orgId, url: whUrl.trim(), events: whEvents } });
    setRevealedSecret(res.secret);
    setWhUrl("");
    await load();
    return "Webhook registered — store the signing secret now; it is shown once.";
  });

  const toggleWebhook = (w: LiveWebhook) => run("toggleWebhook", async () => {
    await liveApi(`/api/v1/webhooks/${encodeURIComponent(w.id)}`, { method: "PATCH", json: { orgId, active: !w.active } });
    await load();
    return `Webhook ${!w.active ? "resumed" : "paused"}.`;
  });

  const deleteWebhook = (w: LiveWebhook) => run("deleteWebhook", async () => {
    await liveApi(`/api/v1/webhooks/${encodeURIComponent(w.id)}?orgId=${encodeURIComponent(orgId)}`, { method: "DELETE" });
    await load();
    return "Webhook removed.";
  });

  const testWebhook = (w: LiveWebhook) => run("testWebhook", async () => {
    const res = await liveApi<{ delivery: { status: string; attempts: number } | null }>(`/api/v1/webhooks/${encodeURIComponent(w.id)}/test`, { json: { orgId } });
    await load();
    return res.delivery ? `Test delivery ${res.delivery.status} after ${res.delivery.attempts} attempt(s).` : "Test delivery queued.";
  });

  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setOk(`${what} copied to clipboard.`);
    } catch {
      setOk(`Clipboard unavailable — select and copy the ${what} manually.`);
    }
  };

  return (
    <div className="page">
      <PageHead
        title="Developer Platform — Live"
        sub="Org-scoped REST API keys (Bearer vlk_live_…), HMAC-signed webhooks with idempotent delivery, and the BSC testnet deployment manifest."
        badge={<Badge variant={l.live ? "verified" : "warning"}>{l.live ? "LIVE API" : "PREVIEW"}</Badge>}
        actions={<button className="btn sm ghost" onClick={() => { void load(); }} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>}
      />

      <OrgGate>
        <div className="stack-4 mt-4">
          {error ? <Notice tone="critical" title="Developer error">{error}</Notice> : null}
          {ok ? <Notice tone="success" title="Done">{ok}</Notice> : null}
          {busy ? <Notice tone="info" title="Working">{busy}…</Notice> : null}

          <div className="grid grid-side" style={{ alignItems: "start" }}>
            <div className="stack-4">
              <Card title="API keys" subtitle="Requires act:developer.keys (Organization owner). Keys are scoped, read-only, rotatable and prospectively revocable.">
                <div className="grid grid2b">
                  <Field label="Key label"><input className="input" value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} /></Field>
                  <Field label="Scopes">
                    <div className="row-wrap" style={{ gap: 8 }}>
                      {SCOPES.map((s) => (
                        <label key={s} className="row" style={{ gap: 4, fontSize: 11.5 }}>
                          <input type="checkbox" checked={keyScopes.includes(s)} onChange={(e) => setKeyScopes(e.target.checked ? [...keyScopes, s] : keyScopes.filter((x) => x !== s))} />
                          {s}
                        </label>
                      ))}
                    </div>
                  </Field>
                </div>
                <button className="btn sm primary mt-3" onClick={createKey} disabled={Boolean(busy) || keyLabel.trim().length < 2 || keyScopes.length === 0}>{busy === "createKey" ? "Issuing…" : "Issue API key"}</button>
                {revealedKey ? (
                  <div className="mt-3 stack-2">
                    <Notice tone="success" title="Copy your key now — it will not be shown again">
                      <code className="mono" style={{ wordBreak: "break-all", fontSize: 11.5 }}>{revealedKey}</code>
                    </Notice>
                    <button className="btn sm ghost" onClick={() => copy(revealedKey, "API key")}>Copy key</button>
                  </div>
                ) : null}
                <div className="mt-3">
                  {keys.length === 0 ? <Empty title="No API keys" body="Issue a scoped key for server-to-server reads." /> : (
                    <table className="tbl">
                      <thead><tr><th>Label</th><th>Masked key</th><th>Scopes</th><th>Status</th><th className="right">Action</th></tr></thead>
                      <tbody>
                        {keys.map((k) => (
                          <tr key={k.id}>
                            <td style={{ fontWeight: 600 }}>{k.label}</td>
                            <td className="mono" style={{ fontSize: 11 }}>{k.masked}</td>
                            <td style={{ fontSize: 11 }}>{k.scopes.join(", ")}</td>
                            <td><Badge variant={k.status === "active" ? "verified" : "default"}>{k.status}</Badge></td>
                            <td className="right">{k.status === "active" ? <button className="btn sm danger" onClick={() => revokeKey(k)} disabled={Boolean(busy)}>Revoke</button> : null}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </Card>

              <Card title="Webhooks" subtitle="HMAC-SHA256 signed (X-Veilora-Signature), dedupe by delivery id, bounded retries with dead-letter status.">
                <div className="grid grid2b">
                  <Field label="Endpoint URL (https:// only)"><input className="input mono" value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://example.com/webhooks/veilora" /></Field>
                  <Field label="Events">
                    <div className="chips">
                      {EVENTS.map((ev) => (
                        <button key={ev} className={`chip ${whEvents.includes(ev) ? "active" : ""}`} onClick={() => setWhEvents(whEvents.includes(ev) ? whEvents.filter((x) => x !== ev) : [...whEvents, ev])}>{ev}</button>
                      ))}
                    </div>
                  </Field>
                </div>
                <button className="btn sm primary mt-3" onClick={createWebhook} disabled={Boolean(busy) || !whUrl.trim() || whEvents.length === 0}>{busy === "createWebhook" ? "Registering…" : "Register webhook"}</button>
                {revealedSecret ? (
                  <div className="mt-3 stack-2">
                    <Notice tone="success" title="Signing secret — shown once">
                      <code className="mono" style={{ wordBreak: "break-all", fontSize: 11.5 }}>{revealedSecret}</code>
                    </Notice>
                    <button className="btn sm ghost" onClick={() => copy(revealedSecret, "Signing secret")}>Copy secret</button>
                  </div>
                ) : null}
                <div className="mt-3 stack-3">
                  {webhooks.length === 0 ? <Empty title="No webhooks" body="Register an https endpoint to receive signed event deliveries." /> : webhooks.map((w) => (
                    <div key={w.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px" }}>
                      <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
                        <span className="mono" style={{ fontSize: 11.5, wordBreak: "break-all" }}>{w.url}</span>
                        <Badge variant={w.active ? "verified" : "default"}>{w.active ? "active" : "paused"}</Badge>
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4 }}>{w.events.join(" · ")} · secret {w.secretMasked}</div>
                      <div className="row-wrap mt-2" style={{ gap: 6 }}>
                        <button className="btn sm ghost" onClick={() => toggleWebhook(w)} disabled={Boolean(busy)}>{w.active ? "Pause" : "Resume"}</button>
                        <button className="btn sm ghost" onClick={() => testWebhook(w)} disabled={Boolean(busy)}>Send test</button>
                        <button className="btn sm danger" onClick={() => deleteWebhook(w)} disabled={Boolean(busy)}>Delete</button>
                      </div>
                      {w.deliveries.length > 0 ? (
                        <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 6 }}>
                          Last delivery: {w.deliveries[0].event} · {w.deliveries[0].status} · {w.deliveries[0].attempts} attempt(s)
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            <div className="stack-4">
              <Card title="Deployment manifest" subtitle="contracts/deployments/bscTestnet.json">
                <div className="kv" style={{ gridTemplateColumns: "140px 1fr", fontSize: 12 }}>
                  <div className="k">Status</div><div className="v"><Badge variant={DEPLOYMENT.status === "deployed" ? "verified" : "warning"}>{DEPLOYMENT.status}</Badge></div>
                  <div className="k">Chain ID</div><div className="v num">{DEPLOYMENT.chainId}</div>
                  <div className="k">Deployer</div><div className="v mono" style={{ fontSize: 11 }}>{DEPLOYMENT.deployer ? shortHex(DEPLOYMENT.deployer, 10, 6) : "—"}</div>
                  <div className="k">Deployed at</div><div className="v">{DEPLOYMENT.deployedAt ?? "—"}</div>
                </div>
                <div className="mt-3 stack-1">
                  {(Object.keys(DEPLOYMENT.contracts) as ContractName[]).length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No contract addresses in manifest yet.</div>
                  ) : (Object.entries(DEPLOYMENT.contracts) as [ContractName, string | undefined][]).map(([name, addr]) => (
                    <div key={name} className="spread" style={{ fontSize: 11.5 }}>
                      <span>{name}</span>
                      <span className="mono" style={{ fontSize: 10.5 }}>{addr ? shortHex(addr, 10, 6) : "—"}</span>
                    </div>
                  ))}
                </div>
              </Card>

              <Card title="API quick reference" subtitle="All /api/v1 routes return { data, sim: false } or { error: { code, message } }">
                <div className="stack-2 mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                  <div>GET  /api/v1/health</div>
                  <div>GET  /api/v1/organizations</div>
                  <div>GET  /api/v1/payroll/batches</div>
                  <div>GET  /api/v1/approvals</div>
                  <div>GET  /api/v1/treasury/assets</div>
                  <div>GET  /api/v1/evidence/events</div>
                  <div>GET  /api/v1/grants/programs</div>
                  <div>GET  /api/v1/grants/allocations</div>
                  <div>POST /api/v1/indexer/sync</div>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 10 }}>
                  Mutating routes require the Idempotency-Key header (8–128 chars) and a session cookie; Bearer vlk_live_… keys are read-only and scope-limited.
                </div>
              </Card>
            </div>
          </div>
        </div>
      </OrgGate>
    </div>
  );
}
