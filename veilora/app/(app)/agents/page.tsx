"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDate, fmtDateTime, cn } from "@/lib/format";
import { Badge, Card, Field, Modal, PageHead, Progress, Switch, Empty, SimBadge, StateChip, Stepper } from "@/components/ui";
import { IconAgents, IconMandate, IconPlay, IconPlus, IconShield, IconAlert, IconClock } from "@/components/Icons";
import { FHE_OPS } from "@/lib/simcrypto";
import type { AgentExecution } from "@/lib/types";

const STATE_TONE: Record<string, "done" | "active" | "failed" | "pending"> = {
  proposed: "pending", policy_check: "active", awaiting_approval: "active", executed: "done", rejected: "failed",
};

export default function AgentControlRoom() {
  const { state, actions } = useWorkspace();
  const [newOpen, setNewOpen] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const [prepFor, setPrepFor] = useState<string | null>(null);
  const [trace, setTrace] = useState<{ agent: string; exec: AgentExecution } | null>(null);
  const [form, setForm] = useState({ name: "", purpose: "", txLimitUsd: 1000, spendLimitUsd: 5000, requiresHumanApproval: true, expiresAt: "2027-06-30" });
  const [op, setOp] = useState({ action: "treasury.convert", amountUsd: 1800, justification: "Scheduled float rebalancing within policy" });
  const [pairCode, setPairCode] = useState<string | null>(null);

  const agent = state.agents.find((a) => a.id === prepFor);

  return (
    <div className="page">
      <PageHead
        title="Agent Control Room"
        sub="Autonomous financial operations under explicit mandates. Agents prepare and propose — they never receive unrestricted wallets or decryption by default."
        badge={<Badge variant="fhe"><IconMandate size={11} /> mandate-bound</Badge>}
        actions={<button className="btn primary sm" onClick={() => setNewOpen(true)}><IconPlus size={14} /> New agent</button>}
      />

      <div className="sim-banner" style={{ background: "rgba(139,92,246,0.06)", borderColor: "var(--border-accent)" }}>
        <IconShield size={14} />
        <span><strong>Contract anchor:</strong> mandates live on <strong>VeilPolicyGuard.sol</strong> — encrypted limits, encrypted usage accumulation, homomorphic pre-authorisation (FHE.le on remaining), instant kill switch. Sandbox: simulated enforcement.</span>
        <button className="btn sm ghost" style={{ marginLeft: "auto", flex: "none" }} onClick={() => setPairOpen(true)}>Pair agent device</button>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))" }}>
        {state.agents.map((a) => {
          const spendPct = a.spendLimitUsd > 0 ? (a.spentUsd / a.spendLimitUsd) * 100 : 0;
          /* spend-rate forecast: seed executions span ~30 days of reference activity */
          const dailyRate = a.spentUsd / 30;
          const daysLeft = dailyRate > 0 ? Math.max(0, (a.spendLimitUsd - a.spentUsd) / dailyRate) : Infinity;
          const allowedOps = ["FHE.add", "FHE.le", "FHE.select", "FHE.eq"];
          return (
            <Card key={a.id} hoverable accent>
              <div className="spread">
                <div className="row" style={{ gap: 10 }}>
                  <span className="orgmark" style={{ background: a.status === "active" ? "var(--grad-amethyst)" : "var(--surface-3)", width: 34, height: 34, borderRadius: 10 }}>
                    <IconAgents size={17} />
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{a.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Expires {fmtDate(a.expiresAt)}</div>
                  </div>
                </div>
                <Badge variant={a.status === "active" ? "verified" : a.status === "paused" ? "warning" : "critical"} pulse={a.status === "active"}>{a.status}</Badge>
              </div>

              <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: "12px 0" }}>{a.purpose}</p>

              <div className="row-wrap" style={{ gap: 6 }}>
                {a.mandate.map((m) => <span key={m} className="tag mono" style={{ fontSize: 10.5 }}>{m}</span>)}
              </div>

              <div className="stack-2 mt-3" style={{ fontSize: 12 }}>
                <div className="spread">
                  <span style={{ color: "var(--text-muted)", textDecoration: "line-through" }}>Cycle spend (sealed in production)</span>
                  <span className="num" data-veil>{fmtUsd(a.spentUsd)} / {fmtUsd(a.spendLimitUsd)}</span>
                </div>
                <Progress value={a.spentUsd} max={Math.max(1, a.spendLimitUsd)} />
                <div className="spread">
                  <span style={{ color: "var(--text-muted)", textDecoration: "line-through" }}>Per-transaction limit (sealed)</span>
                  <span className="num" data-veil>{fmtUsd(a.txLimitUsd)}</span>
                </div>
                <div className="spread">
                  <span style={{ color: "var(--text-muted)", textDecoration: "line-through" }}>Human approval gate</span>
                  <Badge variant={a.requiresHumanApproval ? "warning" : "default"}>{a.requiresHumanApproval ? "required" : "auto within limits"}</Badge>
                </div>
                <div className="spread">
                  <span style={{ color: "var(--text-muted)", textDecoration: "line-through" }}>Spend forecast</span>
                  <Badge variant={daysLeft > 45 ? "verified" : daysLeft > 14 ? "warning" : "critical"}>
                    {daysLeft === Infinity ? "no burn yet" : daysLeft <= 0 ? "limit exhausted" : `limit horizon ≈ ${Math.round(daysLeft)}d`}
                  </Badge>
                </div>
              </div>

              {/* mandate visualizer — allowed FHE ops vs blocked */}
              <div className="mt-3">
                <div className="field-label">Mandate visualizer · encrypted op whitelist</div>
                <div className="row-wrap" style={{ gap: 5 }}>
                  {FHE_OPS.map((o) => {
                    const allowed = allowedOps.includes(o.op);
                    return (
                      <span key={o.op} className="tag mono" style={{ fontSize: 10, opacity: allowed ? 1 : 0.4, borderColor: allowed ? "var(--border-accent)" : undefined }} title={allowed ? `allowed: ${o.note}` : `blocked: ${o.note}`}>
                        {allowed ? "" : "\u2715 "}{o.op}
                      </span>
                    );
                  })}
                </div>
                <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 5 }}>Pre-authorisation compiles to FHE.le(proposed, remaining) on encrypted limits — verdict only, never the numbers.</div>
              </div>

              <div className="row-wrap mt-3" style={{ gap: 8 }}>
                <button className="btn sm primary" disabled={a.status !== "active"} onClick={() => { setPrepFor(a.id); }}>
                  <IconPlay size={12} /> Prepare operation
                </button>
                {a.status === "active" ? (
                  <button className="btn sm ghost" onClick={() => actions.setAgentStatus(a.id, "paused")}><IconClock size={12} /> Pause</button>
                ) : a.status === "paused" ? (
                  <button className="btn sm ghost" onClick={() => actions.setAgentStatus(a.id, "active")}>Resume</button>
                ) : null}
                {a.status !== "revoked" ? <button className="btn sm danger" onClick={() => actions.setAgentStatus(a.id, "revoked")}>Revoke</button> : null}
              </div>

              <div className="mt-4">
                <div className="field-label">Execution history</div>
                {a.executions.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No operations prepared yet.</div>
                ) : (
                  <div className="stack-2" style={{ maxHeight: 240, overflowY: "auto" }}>
                    {a.executions.slice(0, 6).map((e) => (
                      <button key={e.id} className="row" style={{ alignItems: "flex-start", gap: 10, border: "1px solid var(--border)", borderRadius: "var(--r-sm)", padding: "8px 10px", background: "none", textAlign: "left", cursor: "pointer", width: "100%" }} onClick={() => setTrace({ agent: a.name, exec: e })}>
                        <span style={{ color: e.state === "executed" ? "var(--verified)" : e.state === "rejected" ? "var(--critical)" : "var(--warning)", flex: "none", marginTop: 2 }}>
                          {e.state === "rejected" ? <IconAlert size={14} /> : <IconShield size={14} />}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="row-wrap" style={{ gap: 6 }}>
                            <span className="mono" style={{ fontSize: 11, color: "var(--iris)" }}>{e.action}</span>
                            <Badge variant={e.state === "executed" ? "verified" : e.state === "rejected" ? "critical" : "warning"}>{e.state.replace(/_/g, " ")}</Badge>
                            {e.txRef ? <span className="mono" style={{ fontSize: 10.5, color: "var(--text-faint)" }}>{e.txRef.slice(0, 14)}… <SimBadge /></span> : null}
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 3 }}>{e.detail}</div>
                          <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 2 }}>{fmtDateTime(e.at)} · tap for trace</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="mt-4" title="Agent security doctrine" subtitle="Separation of planning from financial authorization" >
        <div className="stack-3" style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
          <div><strong style={{ color: "var(--text-primary)" }}>1 · Explicit mandates.</strong> Every agent carries a capability registry and encrypted spending envelope; anything outside the envelope is rejected by the policy engine, not by the interface.</div>
          <div><strong style={{ color: "var(--text-primary)" }}>2 · No default access.</strong> Agents receive no organization wallet keys and no decryption capability unless explicitly granted, scoped and expiring.</div>
          <div><strong style={{ color: "var(--text-primary)" }}>3 · Human gates.</strong> Sensitive operations escalate into the same 2-of-2 approval workflow used by human-initiated operations.</div>
          <div><strong style={{ color: "var(--text-primary)" }}>4 · Revocation is prospective.</strong> Revoked agents cannot start new operations; prior executions remain as evidence and cannot be erased.</div>
        </div>
      </Card>

      {/* New agent */}
      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Register financial agent" subtitle="Mandate envelope, capability registry and human gates are configured at creation">
        <div className="stack-3">
          <Field label="Name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Grants Screener v1" /></Field>
          <Field label="Purpose"><input className="input" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} placeholder="What this agent is allowed to do, in one sentence" /></Field>
          <div className="grid grid2b">
            <Field label="Spend limit / cycle (USD reference)"><input className="input num" type="number" value={form.spendLimitUsd} onChange={(e) => setForm({ ...form, spendLimitUsd: Number(e.target.value) })} /></Field>
            <Field label="Per-transaction limit"><input className="input num" type="number" value={form.txLimitUsd} onChange={(e) => setForm({ ...form, txLimitUsd: Number(e.target.value) })} /></Field>
          </div>
          <div className="grid grid2b">
            <Field label="Expires"><input className="input" type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></Field>
            <Field label="Human approval gate">
              <Switch on={form.requiresHumanApproval} onChange={(v) => setForm({ ...form, requiresHumanApproval: v })} label={form.requiresHumanApproval ? "required" : "auto-execute within limits"} />
            </Field>
          </div>
          <button className="btn primary" disabled={!form.name || !form.purpose} onClick={() => {
            actions.createAgent({ ...form, capabilities: ["operation.propose", "read-encrypted-aggregates"], expiresAt: new Date(form.expiresAt + "T00:00:00Z").toISOString() });
            setForm({ name: "", purpose: "", txLimitUsd: 1000, spendLimitUsd: 5000, requiresHumanApproval: true, expiresAt: "2027-06-30" });
            setNewOpen(false);
          }}>
            Register agent
          </button>
        </div>
      </Modal>

      {/* Prepare operation */}
      <Modal open={prepFor != null} onClose={() => setPrepFor(null)} title={`Prepare operation — ${agent?.name ?? ""}`} subtitle="Encrypted mandate limits are checked before anything executes">
        <div className="stack-3">
          <Field label="Operation">
            <select className="select" value={op.action} onChange={(e) => setOp({ ...op, action: e.target.value })}>
              <option value="treasury.convert">treasury.convert</option>
              <option value="treasury.rebalance">treasury.rebalance</option>
              <option value="payroll.draft">payroll.draft</option>
              <option value="grant.disbursement">grant.disbursement</option>
            </select>
          </Field>
          <Field label="Amount (USD reference)" hint={`Transaction limit ${fmtUsd(agent?.txLimitUsd ?? 0)} · cycle limit ${fmtUsd(agent?.spendLimitUsd ?? 0)}`}>
            <input className="input num" type="number" value={op.amountUsd} onChange={(e) => setOp({ ...op, amountUsd: Number(e.target.value) })} />
          </Field>
          <Field label="Justification (recorded)"><input className="input" value={op.justification} onChange={(e) => setOp({ ...op, justification: e.target.value })} /></Field>
          <div className="row" style={{ gap: 8 }}>
            <IconShield size={14} style={{ color: "var(--warning)", flex: "none" }} />
            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
              Try an amount above the per-transaction limit to watch the mandate limits reject it and log the attempt.
            </span>
          </div>
          <button className="btn primary" onClick={() => { if (agent) actions.agentPrepare(agent.id, op); setPrepFor(null); }}>
            Submit to policy engine
          </button>
        </div>
      </Modal>

      {/* execution trace stepper */}
      <Modal open={trace != null} onClose={() => setTrace(null)} title={`Execution trace — ${trace?.agent ?? ""}`} subtitle="Every stage recorded with its policy outcome">
        {trace ? (
          <Stepper steps={[
            { label: "proposed", note: trace.exec.action + " — agent prepared the operation with justification.", state: "done" },
            { label: "policy_check", note: "Encrypted mandate limits evaluated (FHE.le on remaining allowance).", state: trace.exec.state === "rejected" ? "failed" : "done" },
            ...(trace.exec.state === "awaiting_approval" ? [{ label: "awaiting_approval", note: "Escalated to 2-of-2 officers — pending human decision.", state: "active" as const }] : []),
            ...(trace.exec.state === "executed" ? [{ label: "executed", note: `Settled within mandate. ${trace.exec.txRef ?? ""}`, state: "done" as const }] : []),
            ...(trace.exec.state === "rejected" ? [{ label: "rejected", note: trace.exec.detail, state: "failed" as const }] : []),
            { label: "evidence recorded", note: "Audit entry appended with classification tag.", state: trace.exec.state === "executed" || trace.exec.state === "rejected" ? "done" as const : "pending" as const },
          ]} />
        ) : null}
      </Modal>

      {/* pairing flow */}
      <Modal open={pairOpen} onClose={() => { setPairOpen(false); setPairCode(null); }} title="Pair an agent device" subtitle="Generates a scoped API key and a one-time pairing code — the device never receives decryption capability">
        <div className="stack-3">
          {pairCode ? (
            <>
              <div style={{ textAlign: "center", padding: "18px 0" }}>
                <div className="mono" style={{ fontSize: 26, fontWeight: 700, letterSpacing: "0.12em", color: "var(--iris)" }}>{pairCode}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6 }}>One-time pairing code — expires in 10 minutes (simulated).</div>
              </div>
              <div className="stack-2" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                <div>1 · Scoped key <code className="mono" style={{ color: "var(--iris)" }}>vlk_live_…</code> issued with <span className="mono">agents:propose</span> scope only.</div>
                <div>2 · Device registers its mandate against VeilPolicyGuard (encrypted limits).</div>
                <div>3 · All operations flow through the policy engine and human gates.</div>
              </div>
            </>
          ) : (
            <>
              <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: 0 }}>
                Pairing issues a least-privilege API key bound to this workspace and a one-time code for the device. Revoking the key kills the device&apos;s access prospectively.
              </p>
              <button className="btn primary" onClick={() => { actions.createApiKey("agent-device-pairing", ["agents:propose", "evidence:read"]); setPairCode(Math.random().toString(36).slice(2, 8).toUpperCase()); }}>
                Generate pairing code + scoped key
              </button>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
