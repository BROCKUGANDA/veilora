"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDateTime } from "@/lib/format";
import { Badge, Card, EncCell, Empty, Field, Modal, PageHead, PrivacyBadge, Progress, SimBadge, StateChip, Tabs } from "@/components/ui";
import { IconPlus, IconLock, IconEyeOff, IconBoundary } from "@/components/Icons";

export default function TreasuryPage() {
  const ws = useWorkspace();
  const { state, actions } = ws;
  const [tab, setTab] = useState("assets");
  const [newBudget, setNewBudget] = useState(false);
  const [newOp, setNewOp] = useState(false);
  const [newDisclosure, setNewDisclosure] = useState(false);
  const [busy, setBusy] = useState(false);

  /* budget form */
  const [bName, setBName] = useState(""); const [bPeriod, setBPeriod] = useState("January 2027");
  const [bAmount, setBAmount] = useState(50000); const [bPolicy, setBPolicy] = useState("comp-v3.2");
  /* operation form */
  const [oTitle, setOTitle] = useState(""); const [oAmount, setOAmount] = useState(1200); const [oRecipient, setORecipient] = useState("");
  /* disclosure form */
  const [dScope, setDScope] = useState("Aggregate treasury composition"); const [dTo, setDTo] = useState("Hana Kim (Auditor)"); const [dDays, setDDays] = useState(14); const [dNote, setDNote] = useState("Year-end audit support.");

  const compBudget = state.budgets.find((b) => b.name === "Monthly compensation");

  const submitOp = async () => {
    if (!oTitle || !oRecipient || oAmount <= 0) return;
    setBusy(true);
    setNewOp(false);
    await actions.createTreasuryOperation({ title: oTitle, amountUsd: oAmount, recipient: oRecipient });
    setOTitle(""); setOAmount(1200); setORecipient("");
    setBusy(false);
  };

  return (
    <div className="page">
      <PageHead
        title="Veil Treasury"
        sub="Encrypted balances, policy-bound spending and authorized financial disclosures. Public on-chain balances and confidential records are deliberately separated."
        badge={<Badge variant="encrypted"><IconLock size={11} /> confidential records</Badge>}
        actions={
          <>
            <button className="btn ghost sm" onClick={() => setNewDisclosure(true)}><IconEyeOff size={14} /> Disclosure</button>
            <button className="btn ghost sm" onClick={() => setNewBudget(true)}><IconPlus size={14} /> Budget</button>
            <button className="btn primary sm" onClick={() => setNewOp(true)}><IconPlus size={14} /> New operation</button>
          </>
        }
      />

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "assets", label: "Assets" },
          { id: "budgets", label: "Budgets", count: state.budgets.length },
          { id: "operations", label: "Operations", count: state.operations.filter((o) => o.module === "treasury" || true).length },
          { id: "disclosure", label: "Disclosure grants", count: state.disclosures.filter((d) => d.status === "active").length },
          { id: "policies", label: "Spending policies", count: state.policies.filter((p) => p.module === "treasury" || p.module === "payroll").length },
        ]}
      />

      <div className="mt-4 stack-4">
        {tab === "assets" && (
          <Card title="Supported asset registry" subtitle="Encrypted treasury records are never rendered as plaintext without an authorized disclosure grant">
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead>
                  <tr><th>Asset</th><th>Chain</th><th>Classification</th><th className="right">Public on-chain balance</th><th>Confidential record</th><th /></tr>
                </thead>
                <tbody>
                  {state.assets.map((a) => (
                    <tr key={a.id}>
                      <td><div style={{ fontWeight: 700 }}>{a.symbol}</div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>{a.name}</div></td>
                      <td style={{ color: "var(--text-muted)" }}>{a.chain}</td>
                      <td><PrivacyBadge classification={a.classification} /></td>
                      <td className="right num">{a.publicBalance.toLocaleString()} {a.symbol}</td>
                      <td><EncCell encRef={a.encRef} shimmer /></td>
                      <td className="right">
                        <button
                          className="btn sm ghost"
                          onClick={() => actions.grantDisclosure({ scope: `Aggregate composition of ${a.symbol} treasury record`, grantedTo: `${ws.currentUser.name} (session)`, days: 7, note: "Owner session aggregate view." })}
                        >
                          Request aggregate
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row mt-3" style={{ gap: 8 }}>
              <IconBoundary size={14} style={{ color: "var(--warning)" }} />
              <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                Metadata honesty: on-chain balances, addresses and transfer timing remain publicly observable even when record values are encrypted — see the privacy matrix.
              </span>
            </div>
          </Card>
        )}

        {tab === "budgets" && (
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
            {state.budgets.map((b) => (
              <Card key={b.id} hoverable accent>
                <div className="spread">
                  <div>
                    <div style={{ fontWeight: 700 }}>{b.name}</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{b.period}</div>
                  </div>
                  <PrivacyBadge classification={b.classification} />
                </div>
                <div className="num mt-3" style={{ fontSize: 24, fontWeight: 600 }}>{fmtUsd(b.amountUsd)}</div>
                <div className="mt-2" style={{ marginBottom: 6, fontSize: 12, color: "var(--text-muted)" }}>
                  Spent reference: <span className="num">{fmtUsd(b.spentUsd)}</span> · policy <Badge variant="default">{b.policyVersion}</Badge>
                </div>
                <Progress value={b.spentUsd} max={b.amountUsd} />
                {compBudget && b.id === compBudget.id ? (
                  <div className="mt-3" style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
                    Checked against payroll batches via FHE.le(FHE.sum(entries), budget) — evaluated on encrypted values (simulated in sandbox).
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        )}

        {tab === "operations" && (
          <Card title="Financial operations" subtitle="Explicit state machines — never settled on submission alone" actions={<button className="btn primary sm" onClick={() => setNewOp(true)}><IconPlus size={14} /> New operation</button>}>
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead><tr><th>Operation</th><th>Module</th><th>Encrypted reference</th><th>Amount reference</th><th>State</th><th>Idempotency</th><th>Settlement</th></tr></thead>
                <tbody>
                  {state.operations.map((o) => (
                    <tr key={o.id}>
                      <td style={{ fontWeight: 600 }}>{o.title}<div style={{ fontSize: 11, color: "var(--text-faint)" }}>policy {o.policyVersion}</div></td>
                      <td><Badge variant="public">{o.module}</Badge></td>
                      <td><EncCell encRef={o.encRef} /></td>
                      <td className="num">{o.amountUsd ? fmtUsd(o.amountUsd) : "—"}</td>
                      <td><StateChip state={o.state} /></td>
                      <td className="mono" style={{ fontSize: 11, color: "var(--text-faint)" }}>{o.idempotencyKey.slice(0, 14)}…</td>
                      <td className="mono" style={{ fontSize: 11, color: o.txRef ? "var(--iris)" : "var(--text-faint)" }}>
                        {o.txRef ?? "—"} {o.txRef ? <SimBadge /> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === "disclosure" && (
          <>
            <Card
              title="Authorized disclosure grants"
              subtitle="Explicit, expiring, revocable — and always recorded"
              actions={<button className="btn primary sm" onClick={() => setNewDisclosure(true)}><IconPlus size={14} /> New grant</button>}
            >
              <div style={{ overflowX: "auto" }}>
                <table className="tbl">
                  <thead><tr><th>Scope</th><th>Granted to</th><th>Granted by</th><th>Expires</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {state.disclosures.map((d) => (
                      <tr key={d.id}>
                        <td style={{ maxWidth: 320 }}>{d.scope}<div style={{ fontSize: 11, color: "var(--text-faint)" }}>{d.note}</div></td>
                        <td>{d.grantedTo}</td>
                        <td style={{ color: "var(--text-muted)" }}>{d.grantedBy}</td>
                        <td className="num" style={{ fontSize: 11.5 }}>{fmtDateTime(d.expiresAt)}</td>
                        <td><Badge variant={d.status === "active" ? "verified" : "default"}>{d.status}</Badge></td>
                        <td className="right">
                          {d.status === "active" ? <button className="btn sm danger" onClick={() => actions.revokeDisclosure(d.id)}>Revoke</button> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title="Revocation semantics" subtitle="Documented limitation, enforced honestly">
              <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                <IconBoundary size={18} style={{ color: "var(--warning)", flex: "none", marginTop: 2 }} />
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                  Revocation is enforced <strong>prospectively</strong>: future access is blocked immediately. Information already
                  decrypted under a valid grant cannot be cryptographically recalled — VEILORA never promises retroactive
                  revocation. Every grant and revocation is itself recorded as evidence.
                </div>
              </div>
            </Card>
          </>
        )}

        {tab === "policies" && (
          <Card title="Spending policies" subtitle="Versioned and immutable once referenced by an operation">
            <div className="stack-4">
              {state.policies.map((p) => (
                <div key={p.id} className="row" style={{ alignItems: "flex-start", gap: 14, borderBottom: "1px solid var(--border)", paddingBottom: 14 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row-wrap">
                      <span style={{ fontWeight: 700, fontSize: 13 }}>{p.name}</span>
                      <Badge variant="default">{p.version}</Badge>
                      <Badge variant="public">{p.module}</Badge>
                      {p.active ? <Badge variant="verified">active</Badge> : <Badge variant="default">inactive</Badge>}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>{p.description}</div>
                    <code className="mono mt-2" style={{ display: "inline-block", fontSize: 11.5, color: "var(--iris)", background: "rgba(139,92,246,0.08)", border: "1px solid var(--border-accent)", borderRadius: 6, padding: "4px 8px" }}>{p.expression}</code>
                  </div>
                  <button className="btn sm ghost" onClick={() => actions.togglePolicy(p.id)}>{p.active ? "Deactivate" : "Activate"}</button>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Budget modal */}
      <Modal open={newBudget} onClose={() => setNewBudget(false)} title="Create encrypted budget" subtitle="Stored as a policy-bound confidential allocation">
        <div className="stack-3">
          <Field label="Name"><input className="input" value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Q1 contributor compensation" /></Field>
          <div className="grid grid2b">
            <Field label="Period"><input className="input" value={bPeriod} onChange={(e) => setBPeriod(e.target.value)} /></Field>
            <Field label="Amount (USD reference)"><input className="input num" type="number" value={bAmount} onChange={(e) => setBAmount(Number(e.target.value))} /></Field>
          </div>
          <Field label="Pin to policy version" hint="Operations reference immutable policy versions — mismatches are rejected.">
            <select className="select" value={bPolicy} onChange={(e) => setBPolicy(e.target.value)}>
              <option value="comp-v3.2">comp-v3.2</option>
              <option value="tr-v1.7">tr-v1.7</option>
              <option value="grant-v1.4">grant-v1.4</option>
            </select>
          </Field>
          <button className="btn primary" onClick={() => { if (bName && bAmount > 0) { actions.createBudget({ name: bName, period: bPeriod, amountUsd: bAmount, policyVersion: bPolicy }); setBName(""); setNewBudget(false); } }}>
            Create encrypted budget
          </button>
        </div>
      </Modal>

      {/* Operation modal */}
      <Modal open={newOp} onClose={() => setNewOp(false)} title="New treasury operation" subtitle="Client-side encryption → encrypted policy check → approval → settlement (simulated)">
        <div className="stack-3">
          <Field label="Title"><input className="input" value={oTitle} onChange={(e) => setOTitle(e.target.value)} placeholder="Operational float conversion" /></Field>
          <div className="grid grid2b">
            <Field label="Amount (USD reference)"><input className="input num" type="number" value={oAmount} onChange={(e) => setOAmount(Number(e.target.value))} /></Field>
            <Field label="Recipient wallet" hint="Simulated address; addresses remain public metadata.">
              <input className="input mono" value={oRecipient} onChange={(e) => setORecipient(e.target.value)} placeholder="0x…" />
            </Field>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <IconBoundary size={14} style={{ color: "var(--warning)", flex: "none" }} />
            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Policy tr-v1.7: transfers ≥ $5,000 reference escalate to 2-of-2 officer approval.</span>
          </div>
          <button className="btn primary" disabled={busy || !oTitle || !oRecipient} onClick={submitOp}>{busy ? "Encrypting…" : "Encrypt and submit"}</button>
        </div>
      </Modal>

      {/* Disclosure modal */}
      <Modal open={newDisclosure} onClose={() => setNewDisclosure(false)} title="Grant authorized disclosure" subtitle="Scoped, expiring, recorded">
        <div className="stack-3">
          <Field label="Scope"><input className="input" value={dScope} onChange={(e) => setDScope(e.target.value)} /></Field>
          <div className="grid" style={{ gridTemplateColumns: "2fr 1fr" }}>
            <Field label="Grantee"><input className="input" value={dTo} onChange={(e) => setDTo(e.target.value)} /></Field>
            <Field label="TTL (days)"><input className="input num" type="number" value={dDays} onChange={(e) => setDDays(Number(e.target.value))} /></Field>
          </div>
          <Field label="Justification (recorded in evidence)"><input className="input" value={dNote} onChange={(e) => setDNote(e.target.value)} /></Field>
          <button className="btn primary" onClick={() => { actions.grantDisclosure({ scope: dScope, grantedTo: dTo, days: Math.max(1, dDays), note: dNote }); setNewDisclosure(false); }}>
            Grant disclosure
          </button>
        </div>
      </Modal>
    </div>
  );
}
