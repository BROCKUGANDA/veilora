"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtDate, fmtDateTime, cn } from "@/lib/format";
import { Badge, Card, Field, Modal, PageHead, Tabs, Empty } from "@/components/ui";
import { IconKey, IconWebhook, IconDeveloper, IconPlus, IconTrash, IconDownload, IconDoc, IconProof, IconZap } from "@/components/Icons";
import { ContractExplorer } from "./ContractExplorer";
import { simRef } from "@/lib/simcrypto";

const ENDPOINTS = [
  ["POST", "/v1/payroll/batches", "Create an encrypted payroll batch (confidential inputs travel client-encrypted)"],
  ["POST", "/v1/payroll/batches/:id/approvals", "Request 2-of-2 officer authorization"],
  ["POST", "/v1/payroll/batches/:id/execution", "Execute an approved batch against settlement"],
  ["GET", "/v1/treasury/assets", "Public balances + encrypted record references (never decrypted values)"],
  ["POST", "/v1/treasury/disclosures", "Create a scoped, expiring disclosure grant"],
  ["DELETE", "/v1/treasury/disclosures/:id", "Revoke prospectively (already-disclosed data is not recalled)"],
  ["POST", "/v1/grants/:program/applications/:id/allocation", "Record encrypted allocation + milestones"],
  ["POST", "/v1/agents/:id/operations", "Submit an agent-prepared operation against its mandate limits"],
  ["GET", "/v1/evidence/events", "Paginated audit evidence with classification filters"],
  ["POST", "/v1/webhooks", "Register a signed webhook endpoint"],
];

const ERRORS = [
  ["401", "unauthenticated", "Missing or invalid session/API key."],
  ["403", "disclosure_denied", "Caller lacks a valid disclosure grant — no values are leaked in the error."],
  ["409", "idempotency_conflict", "Same idempotency key with a different payload."],
  ["409", "policy_version_mismatch", "Operation pinned to an immutable policy version that no longer matches."],
  ["422", "invalid_encrypted_input", "Ciphertext failed type/provenance validation."],
  ["423", "contract_paused", "Affected contracts are paused; retry after security review."],
  ["429", "rate_limited", "Exceeded tier limits — see Rate limits."],
  ["503", "rpc_degraded", "Provider failover engaged; operation remains in DRAFT/VALIDATING state."],
];

const SDK_SNIPPET = `import { VeilClient } from "@veilora/sdk";
import { createFheInstance } from "@veilora/sdk/zama"; // Zama fhEVM client (production)

const veil = new VeilClient({ network: "bnb-testnet", orgId: "org-1" });
const fhe = await createFheInstance();          // TFHE keypair + public params

// 1. Confidential input — encrypted BEFORE it leaves your process
const salary = await fhe.encrypt_uint64(3_400);

// 2. Encrypted batch — the platform never receives plaintext compensation
const batch = await veil.payroll.createBatch({
  period: "December 2026",
  entries: directory.map(c => ({ contributorId: c.id, amount: salary.for(c.id) })),
  policyVersion: "comp-v3.2",                   // immutable policy pin
  idempotencyKey: crypto.randomUUID(),
});

// 3. Policy + approvals + settlement are orchestrated on encrypted state
await veil.payroll.requestApproval(batch.id);   // 2-of-2 officers
const evidence = await veil.payroll.execute(batch.id);
console.log(evidence.settlementRef, evidence.policyVersion);`;

export default function DeveloperPage() {
  const { state, actions } = useWorkspace();
  const [tab, setTab] = useState("api");
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyLabel, setKeyLabel] = useState("");
  const [revealed, setRevealed] = useState<string | null>(null);
  const [whOpen, setWhOpen] = useState(false);
  const [whUrl, setWhUrl] = useState("");
  const [whEvents, setWhEvents] = useState<string[]>(["payroll.batch.settled"]);
  /* request playground */
  const [pgEp, setPgEp] = useState(0);
  const [pgBusy, setPgBusy] = useState(false);
  const [pgResp, setPgResp] = useState<{ code: number; ms: number; body: string } | null>(null);

  return (
    <div className="page">
      <PageHead
        title="Developer Platform"
        sub="Typed SDK, versioned APIs, API keys, signed webhooks and integration guides for confidential financial workflows."
        badge={<Badge variant="info">API v1 · versioned</Badge>}
      />

      <Tabs active={tab} onChange={setTab} tabs={[
        { id: "api", label: "API reference" },
        { id: "sdk", label: "SDK" },
        { id: "contracts", label: "fhEVM contracts" },
        { id: "keys", label: "API keys", count: state.apiKeys.filter((k) => k.status === "active").length },
        { id: "webhooks", label: "Webhooks", count: state.webhooks.length },
      ]} />

      <div className="stack-4 mt-4">
        {tab === "api" && (
          <>
            <Card title="Authentication" subtitle="Server-to-server integration contract">
              <div className="stack-2" style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                <div><code className="mono" style={{ color: "var(--iris)" }}>Authorization: Bearer vlk_live_…</code> — API keys are scoped (least privilege), rotatable and revocable prospectively.</div>
                <div>Webhook deliveries are HMAC-signed (<code className="mono" style={{ color: "var(--iris)" }}>X-Veilora-Signature</code>); consumers must verify signatures and dedupe by delivery id.</div>
                <div>All confidential inputs must already be client-encrypted with the Zama SDK in production — the API never accepts plaintext compensation.</div>
              </div>
            </Card>
            <Card title="Endpoints (v1)">
              <table className="tbl">
                <thead><tr><th>Method</th><th>Path</th><th>Description</th></tr></thead>
                <tbody>
                  {ENDPOINTS.map(([m, p, d], i) => (
                    <tr key={i}>
                      <td><Badge variant={m === "GET" ? "info" : m === "POST" ? "fhe" : "warning"}>{m}</Badge></td>
                      <td className="mono" style={{ fontSize: 11.5 }}>{p}</td>
                      <td style={{ fontSize: 12, color: "var(--text-secondary)" }}>{d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <div className="grid grid2b">
              <Card title="Error reference">
                <table className="tbl">
                  <thead><tr><th>HTTP</th><th>Code</th><th>Meaning</th></tr></thead>
                  <tbody>
                    {ERRORS.map(([c, code, d], i) => (
                      <tr key={i}>
                        <td className="num">{c}</td>
                        <td className="mono" style={{ fontSize: 11, color: "var(--iris)" }}>{code}</td>
                        <td style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{d}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              <Card title="Rate limits & sandbox">
                <div className="stack-2" style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                  <div className="spread"><span>Starter</span><Badge variant="default">60 req/min</Badge></div>
                  <div className="spread"><span>Growth</span><Badge variant="default">300 req/min</Badge></div>
                  <div className="spread"><span>Enterprise</span><Badge variant="default">custom</Badge></div>
                  <div style={{ color: "var(--text-muted)", fontSize: 12 }}>Sandbox environment mirrors production contracts on BNB testnet with simulated settlement; responses carry <code className="mono" style={{ color: "var(--warning)" }}>sim: true</code> markers.</div>
                </div>
              </Card>
            </div>

            <Card title="Request playground" subtitle="Compose a sample call — responses are generated locally with SIM_-prefixed artifacts" actions={<Badge variant="sim">simulated transport</Badge>}>
              <div className="stack-3">
                <Field label="Endpoint">
                  <select className="select" value={pgEp} onChange={(e) => { setPgEp(Number(e.target.value)); setPgResp(null); }}>
                    {ENDPOINTS.map(([m, p], i) => <option key={i} value={i}>{m} {p}</option>)}
                  </select>
                </Field>
                <pre className="codeview" style={{ maxHeight: 180 }}>{JSON.stringify({
                  idempotencyKey: `idem_pg_${simRef(String(pgEp)).slice(6, 18)}`,
                  payload: ENDPOINTS[pgEp][1].includes("payroll")
                    ? { entries: [{ contributorId: "c_101", enc: simRef("pg:entry") + ".ct" }], policyVersion: "comp-v3.2" }
                    : { scope: "Aggregate treasury composition", ttlDays: 14 },
                }, null, 2)}</pre>
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn primary sm" disabled={pgBusy} onClick={() => {
                    setPgBusy(true); setPgResp(null);
                    const t0 = performance.now();
                    window.setTimeout(() => {
                      setPgBusy(false);
                      setPgResp({
                        code: 200,
                        ms: Math.round(performance.now() - t0) + 38,
                        body: JSON.stringify({
                          data: ENDPOINTS[pgEp][1].includes("batches") ? { batchId: "pb_new_001", state: "VALIDATING", encRef: `enc_${simRef("pg")}` } : { disclosureId: `dg_${simRef("pg")}`, status: "active" },
                          settlementRef: ENDPOINTS[pgEp][1].includes("execution") ? simRef(`pg:settle:${pgEp}`) : undefined,
                          sim: true,
                        }, null, 2),
                      });
                    }, 420);
                  }}><IconZap size={13} /> {pgBusy ? "Sending…" : "Send (simulated)"}</button>
                  {pgResp ? <Badge variant="verified">{pgResp.code} · {pgResp.ms} ms</Badge> : null}
                </div>
                {pgResp ? <pre className="codeview" style={{ maxHeight: 220 }}>{pgResp.body}</pre> : null}
              </div>
            </Card>
          </>
        )}

        {tab === "sdk" && (
          <>
            <Card title="Typed VEILORA SDK — design target" subtitle="Clear separation: wallet ops · encryption ops · application APIs · contract interactions" actions={<Badge variant="sim">design target</Badge>}>
              <pre className="mono" style={{ background: "rgba(8,9,13,0.7)", border: "1px solid var(--border)", borderRadius: "var(--r-md)", padding: 16, overflowX: "auto", fontSize: 11.5, lineHeight: 1.6, margin: 0, color: "var(--text-secondary)" }}>
                {SDK_SNIPPET}
              </pre>
              <div className="row mt-3" style={{ gap: 8 }}>
                <IconDoc size={14} style={{ color: "var(--text-faint)" }} />
                <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                  In production the encryption import resolves to the Zama fhEVM client SDK (TFHE); this sandbox substitutes a WebCrypto stand-in and labels it honestly.
                </span>
              </div>
            </Card>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
              {["Payroll systems", "Treasury systems", "Grant management", "Autonomous agents", "External accounting"].map((s) => (
                <Card key={s} hoverable>
                  <div className="row" style={{ gap: 10 }}>
                    <IconDeveloper size={16} style={{ color: "var(--iris)" }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{s}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>sample integration guide — planned with launch</div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </>
        )}

        {tab === "contracts" && <ContractExplorer />}

        {tab === "keys" && (
          <Card
            title="API keys"
            subtitle="Scoped, masked at rest, revocable prospectively"
            actions={<button className="btn primary sm" onClick={() => setKeyOpen(true)}><IconPlus size={13} /> Create key</button>}
          >
            {state.apiKeys.length === 0 ? (
              <Empty icon={<IconKey size={20} />} title="No API keys" />
            ) : (
              <table className="tbl">
                <thead><tr><th>Label</th><th>Key</th><th>Scopes</th><th>Created</th><th>Last used</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {state.apiKeys.map((k) => (
                    <tr key={k.id}>
                      <td style={{ fontWeight: 600 }}>{k.label}</td>
                      <td className="mono" style={{ fontSize: 11.5 }}>{k.masked}</td>
                      <td><div className="row-wrap" style={{ gap: 4 }}>{k.scopes.map((s) => <span key={s} className="tag mono" style={{ fontSize: 10 }}>{s}</span>)}</div></td>
                      <td className="num" style={{ fontSize: 11.5 }}>{fmtDate(k.createdAt)}</td>
                      <td className="num" style={{ fontSize: 11.5 }}>{k.lastUsed ? fmtDate(k.lastUsed) : "—"}</td>
                      <td><Badge variant={k.status === "active" ? "verified" : "critical"}>{k.status}</Badge></td>
                      <td className="right">{k.status === "active" ? <button className="btn sm danger" onClick={() => actions.revokeApiKey(k.id)}>Revoke</button> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {revealed ? (
              <div className="row mt-3" style={{ gap: 10, border: "1px solid var(--border-verified)", background: "rgba(64,217,177,0.06)", borderRadius: "var(--r-md)", padding: "10px 12px" }}>
                <IconDownload size={15} style={{ color: "var(--verified)" }} />
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>Copy your key now — it will not be shown again</div>
                  <div className="mono" style={{ fontSize: 12, wordBreak: "break-all" }}>{revealed}</div>
                </div>
                <button className="btn sm ghost" style={{ marginLeft: "auto" }} onClick={() => { navigator.clipboard?.writeText(revealed); }}>Copy</button>
              </div>
            ) : null}
          </Card>
        )}

        {tab === "webhooks" && (
          <Card
            title="Webhooks"
            subtitle="Signed payloads · idempotent consumers · dedupe by delivery id"
            actions={<button className="btn primary sm" onClick={() => setWhOpen(true)}><IconPlus size={13} /> Add endpoint</button>}
          >
            {state.webhooks.length === 0 ? (
              <Empty icon={<IconWebhook size={20} />} title="No endpoints registered" />
            ) : (
              <div className="stack-4">
                {state.webhooks.map((w) => (
                  <div key={w.id} className="stack-3" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 16 }}>
                    <div className="spread row-wrap">
                      <div>
                        <div className="mono" style={{ fontSize: 12.5, fontWeight: 700 }}>{w.url}</div>
                        <div className="row-wrap mt-2" style={{ gap: 4 }}>
                          {w.events.map((e) => <span key={e} className="tag mono" style={{ fontSize: 10 }}>{e}</span>)}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <Badge variant={w.status === "active" ? "verified" : "warning"}>{w.status}</Badge>
                        <span className="mono" style={{ fontSize: 11, color: "var(--text-faint)" }}>{w.secretMasked}</span>
                        <button className="btn sm ghost" onClick={() => actions.toggleWebhook(w.id)}>{w.status === "active" ? "Pause" : "Resume"}</button>
                        <button className="btn sm ghost" onClick={() => actions.testWebhook(w.id)}>Send test</button>
                        <button className="btn sm danger" onClick={() => actions.deleteWebhook(w.id)}><IconTrash size={13} /></button>
                      </div>
                    </div>
                    <div style={{ maxHeight: 180, overflowY: "auto", border: "1px solid var(--border)", borderRadius: "var(--r-md)" }}>
                      <table className="tbl">
                        <thead><tr><th>Delivery</th><th>Event</th><th>Response</th><th className="right">Duration</th></tr></thead>
                        <tbody>
                          {w.deliveries.map((d) => (
                            <tr key={d.id}>
                              <td className="num" style={{ fontSize: 11.5 }}>{fmtDateTime(d.at)}</td>
                              <td className="mono" style={{ fontSize: 11 }}>{d.event}</td>
                              <td><Badge variant={d.code < 300 ? "verified" : "critical"}>{d.code}</Badge></td>
                              <td className="right num" style={{ fontSize: 11.5 }}>{d.ms} ms</td>
                            </tr>
                          ))}
                          {w.deliveries.length === 0 ? <tr><td colSpan={4} style={{ color: "var(--text-muted)", fontSize: 12 }}>No deliveries yet — send a test event.</td></tr> : null}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="row mt-3" style={{ gap: 8 }}>
              <IconProof size={14} style={{ color: "var(--text-faint)" }} />
              <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Failed deliveries retry with bounded exponential backoff, then dead-letter. Duplicate webhook events must be tolerated by consumers.</span>
            </div>
          </Card>
        )}
      </div>

      <Modal open={keyOpen} onClose={() => { setKeyOpen(false); setRevealed(null); }} title="Create API key" subtitle="Full key is shown once, then only a masked reference is stored">
        <div className="stack-3">
          <Field label="Label"><input className="input" value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} placeholder="e.g. accounting integration" /></Field>
          <button className="btn primary" disabled={!keyLabel} onClick={() => { const full = actions.createApiKey(keyLabel, ["payroll:read", "treasury:read", "evidence:read"]); setRevealed(full); setKeyLabel(""); setKeyOpen(false); }}>
            Generate key
          </button>
        </div>
      </Modal>

      <Modal open={whOpen} onClose={() => setWhOpen(false)} title="Register webhook endpoint" subtitle="Payloads are HMAC-signed; consumers must be idempotent">
        <div className="stack-3">
          <Field label="Endpoint URL"><input className="input mono" value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://ops.example.com/hooks/veilora" /></Field>
          <Field label="Event subscriptions">
            <div className="stack-2">
              {["payroll.batch.settled", "approval.decided", "agent.execution", "treasury.disclosure.granted", "security.incident"].map((e) => (
                <label key={e} className="row" style={{ gap: 8, fontSize: 12.5, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={whEvents.includes(e)}
                    onChange={(ev) => setWhEvents(ev.target.checked ? [...whEvents, e] : whEvents.filter((x) => x !== e))}
                  />
                  <span className="mono" style={{ fontSize: 11.5 }}>{e}</span>
                </label>
              ))}
            </div>
          </Field>
          <button className="btn primary" disabled={!whUrl || whEvents.length === 0} onClick={() => { actions.addWebhook(whUrl, whEvents); setWhUrl(""); setWhEvents(["payroll.batch.settled"]); setWhOpen(false); }}>
            Register endpoint
          </button>
        </div>
      </Modal>

    </div>
  );
}
