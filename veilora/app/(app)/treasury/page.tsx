"use client";

import { useMemo, useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDateTime, cn } from "@/lib/format";
import { Badge, Card, Drawer, EncCell, Empty, Field, KV, Modal, PageHead, PrivacyBadge, Progress, SimBadge, StateChip, Tabs } from "@/components/ui";
import { Permitted } from "@/components/RouteGuard";
import { Donut, Sparkline, Gauge } from "@/components/charts";
import { IconPlus, IconLock, IconEyeOff, IconBoundary } from "@/components/Icons";
import { simRef } from "@/lib/simcrypto";
import type { TreasuryAsset } from "@/lib/types";

/* deterministic 30-day reference flows (no Math.random — SSR-stable) */
function flowSeries(seed: number): number[] {
  return Array.from({ length: 30 }, (_, i) => {
    const x = i + seed;
    return Math.round(18000 + 9000 * Math.sin(x / 4.2) + 5200 * Math.sin(x / 1.7 + seed) + (x % 5) * 900);
  });
}

const PALETTE = ["#8B5CF6", "#40D9B1", "#6AA6FF", "#B9A0FF", "#E6B450", "#777C91"];

export default function TreasuryPage() {
  const ws = useWorkspace();
  const { state, actions } = ws;
  const [tab, setTab] = useState("assets");
  const [newBudget, setNewBudget] = useState(false);
  const [newOp, setNewOp] = useState(false);
  const [newDisclosure, setNewDisclosure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drill, setDrill] = useState<TreasuryAsset | null>(null);
  const [burn, setBurn] = useState(24000);

  /* budget form */
  const [bName, setBName] = useState(""); const [bPeriod, setBPeriod] = useState("January 2027");
  const [bAmount, setBAmount] = useState(50000); const [bPolicy, setBPolicy] = useState("comp-v3.2");
  /* operation form */
  const [oTitle, setOTitle] = useState(""); const [oAmount, setOAmount] = useState(1200); const [oRecipient, setORecipient] = useState("");
  /* disclosure form */
  const [dScope, setDScope] = useState("Aggregate treasury composition"); const [dTo, setDTo] = useState("Hana Kim (Auditor)"); const [dDays, setDDays] = useState(14); const [dNote, setDNote] = useState("Year-end audit support.");

  const compBudget = state.budgets.find((b) => b.name === "Monthly compensation");

  const inflow = useMemo(() => flowSeries(2), []);
  const outflow = useMemo(() => flowSeries(7), []);
  const totalUsd = useMemo(() => state.assets.reduce((s, a) => s + a.usdReference, 0), [state.assets]);
  const topShare = useMemo(() => {
    if (totalUsd === 0) return 0;
    return Math.max(...state.assets.map((a) => a.usdReference)) / totalUsd;
  }, [state.assets, totalUsd]);
  const runwayMonths = burn > 0 ? totalUsd / burn : Infinity;
  const activePolicies = state.policies.filter((p) => p.active).length;
  const healthScore = Math.round(
    (0.45 * Math.min(1, runwayMonths / 6) + 0.30 * (1 - topShare) + 0.25 * (activePolicies / Math.max(1, state.policies.length))) * 100,
  );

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
            <Permitted perm="act:treasury.budget"><button className="btn ghost sm" onClick={() => setNewBudget(true)}><IconPlus size={14} /> Budget</button></Permitted>
            <Permitted perm="act:treasury.operate"><button className="btn primary sm" onClick={() => setNewOp(true)}><IconPlus size={14} /> New operation</button></Permitted>
          </>
        }
      />

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "assets", label: "Assets" },
          { id: "budgets", label: "Budgets", count: state.budgets.length },
          { id: "operations", label: "Operations", count: state.operations.length },
          { id: "disclosure", label: "Disclosure grants", count: state.disclosures.filter((d) => d.status === "active").length },
          { id: "policies", label: "Spending policies", count: state.policies.filter((p) => p.module === "treasury" || p.module === "payroll").length },
        ]}
      />

      <div className="mt-4 stack-4">
        {tab === "assets" && (
          <>
            {/* ---- treasury health panel: composition + flows + runway + guard ---- */}
            <div className="grid grid3">
              <Card title="Composition" subtitle="Masked shares by USD reference — encrypted values are never charted directly">
                <Donut
                  segments={state.assets.map((a, i) => ({ label: a.symbol, value: a.usdReference, color: PALETTE[i % PALETTE.length] }))}
                  center={<><div className="num" style={{ fontSize: 15, fontWeight: 700 }}>{fmtUsd(totalUsd, { compact: true })}</div><div style={{ fontSize: 9.5, color: "var(--text-faint)" }}>reference</div></>}
                />
              </Card>
              <Card title="30-day reference flows" subtitle="Deterministic simulation series — SIM artifacts, not on-chain data">
                <div className="stack-3">
                  <div className="spread">
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Inflow</span>
                    <Sparkline data={inflow} width={190} height={40} color="#40D9B1" />
                  </div>
                  <div className="spread">
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Outflow</span>
                    <Sparkline data={outflow} width={190} height={40} color="#8B5CF6" />
                  </div>
                  <div className="spread" style={{ fontSize: 11, color: "var(--text-faint)" }}>
                    <span>30d net: <span className="num" style={{ color: inflow.reduce((a, b) => a + b, 0) >= outflow.reduce((a, b) => a + b, 0) ? "var(--verified)" : "var(--critical)" }}>{fmtUsd(inflow.reduce((a, b) => a + b, 0) - outflow.reduce((a, b) => a + b, 0), { compact: true })}</span></span>
                    <SimBadge label="SIM series" />
                  </div>
                </div>
              </Card>
              <Card title="Treasury health" subtitle="Runway · concentration · policy coverage (weighted)">
                <Gauge value={healthScore} max={100} label="health score" sub="computed from encrypted-module references" />
                <div className="stack-2 mt-3" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                  <div className="spread"><span>Runway at {fmtUsd(burn, { compact: true })}/mo burn</span><span className="num">{runwayMonths === Infinity ? "∞" : `${runwayMonths.toFixed(1)} mo`}</span></div>
                  <div className="spread"><span>Largest asset share</span><span className="num" style={{ color: topShare > 0.4 ? "var(--warning)" : "var(--text-primary)" }}>{Math.round(topShare * 100)}%</span></div>
                  <div className="spread"><span>Active policies</span><span className="num">{activePolicies}/{state.policies.length}</span></div>
                </div>
              </Card>
            </div>

            {topShare > 0.4 ? (
              <div className="sim-banner" style={{ background: "rgba(230,180,80,0.08)", borderColor: "rgba(230,180,80,0.4)", color: "var(--warning)" }}>
                <IconBoundary size={14} />
                <span><strong>Allocation guard:</strong> {state.assets.reduce((a, b) => a.usdReference > b.usdReference ? a : b).symbol} holds {Math.round(topShare * 100)}% of reference composition — above the 40% diversification guideline. Encrypted totals are unaffected.</span>
              </div>
            ) : null}

            <Card title="Runway calculator" subtitle="Local projection only — nothing is transmitted; encrypted records remain sealed">
              <div className="stack-3">
                <div className="spread">
                  <label className="field-label" style={{ margin: 0 }}>Monthly burn (USD reference)</label>
                  <span className="num" style={{ fontWeight: 700 }}>{fmtUsd(burn)}</span>
                </div>
                <input type="range" min={8000} max={60000} step={1000} value={burn} onChange={(e) => setBurn(Number(e.target.value))} style={{ width: "100%", accentColor: "#8B5CF6" }} aria-label="Monthly burn rate" />
                <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                  <Badge variant={runwayMonths >= 6 ? "verified" : runwayMonths >= 3 ? "warning" : "critical"}>
                    {runwayMonths === Infinity ? "∞" : `${runwayMonths.toFixed(1)} months`} of runway
                  </Badge>
                  <Badge variant="default">exhaustion ≈ {runwayMonths === Infinity ? "—" : new Date(Date.now() + runwayMonths * 30 * 864e5).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</Badge>
                  <span style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Guideline: ≥ 6 months for operating treasuries.</span>
                </div>
              </div>
            </Card>

            <Card title="Supported asset registry" subtitle="Tap a row for the drill-down. Encrypted records are never rendered as plaintext without an authorized disclosure grant">
              <div style={{ overflowX: "auto" }}>
                <table className="tbl cardify">
                  <thead>
                    <tr><th>Asset</th><th>Chain</th><th>Classification</th><th className="right">Public on-chain balance</th><th>Confidential record</th><th /></tr>
                  </thead>
                  <tbody>
                    {state.assets.map((a) => (
                      <tr key={a.id} onClick={() => setDrill(a)} style={{ cursor: "pointer" }}>
                        <td data-label="Asset"><div style={{ fontWeight: 700 }}>{a.symbol}</div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>{a.name}</div></td>
                        <td data-label="Chain" style={{ color: "var(--text-muted)" }}>{a.chain}</td>
                        <td data-label="Classification"><PrivacyBadge classification={a.classification} /></td>
                        <td data-label="Public balance" className="right num">{a.publicBalance.toLocaleString()} {a.symbol}</td>
                        <td data-label="Confidential record"><EncCell encRef={a.encRef} shimmer /></td>
                        <td data-label="Actions" className="right">
                          <button
                            className="btn sm ghost"
                            onClick={(e) => { e.stopPropagation(); actions.grantDisclosure({ scope: `Aggregate composition of ${a.symbol} treasury record`, grantedTo: `${ws.currentUser.name} (session)`, days: 7, note: "Owner session aggregate view." }); }}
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
          </>
        )}

        {tab === "budgets" && (
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
            {state.budgets.map((b) => {
              const pct = b.amountUsd > 0 ? b.spentUsd / b.amountUsd : 1;
              const dailyBurn = b.spentUsd / 15; /* mid-period reference assumption */
              const daysLeft = dailyBurn > 0 ? Math.max(0, (b.amountUsd - b.spentUsd) / dailyBurn) : Infinity;
              const tone = pct >= 1 ? "critical" : pct >= 0.85 ? "warning" : "verified";
              return (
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
                  <div className="row-wrap mt-3" style={{ gap: 6 }}>
                    <Badge variant={tone as "critical" | "warning" | "verified"}>{Math.round(pct * 100)}% consumed</Badge>
                    <Badge variant="default" className="num">
                      {daysLeft === Infinity || daysLeft <= 0 ? "projection n/a" : `projected exhaustion ${new Date(Date.now() + daysLeft * 864e5).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
                    </Badge>
                  </div>
                  <div className="mt-2" style={{ fontSize: 10.5, color: "var(--text-faint)" }}>Linear projection on reference burn — simulated, not a forecast guarantee.</div>
                  {compBudget && b.id === compBudget.id ? (
                    <div className="mt-3" style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
                      Checked against payroll batches via FHE.le(FHE.sum(entries), budget) — evaluated on encrypted values (simulated in sandbox).
                    </div>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )}

        {tab === "operations" && (
          <Card title="Financial operations" subtitle="Every step is explicit — settlement is never assumed on submission alone" actions={<Permitted perm="act:treasury.operate"><button className="btn primary sm" onClick={() => setNewOp(true)}><IconPlus size={14} /> New operation</button></Permitted>}>
            {state.operations.length === 0 ? <Empty title="No operations yet" body="Submit a treasury operation to walk the encrypt → policy → approve → settle sequence." /> : (
              <div style={{ overflowX: "auto" }}>
                <table className="tbl cardify">
                  <thead><tr><th>Operation</th><th>Module</th><th>Encrypted reference</th><th>Amount reference</th><th>State</th><th>Idempotency</th><th>Settlement</th></tr></thead>
                  <tbody>
                    {state.operations.map((o) => (
                      <tr key={o.id}>
                        <td data-label="Operation" style={{ fontWeight: 600 }}>{o.title}<div style={{ fontSize: 11, color: "var(--text-faint)" }}>policy {o.policyVersion}</div></td>
                        <td data-label="Module"><Badge variant="public">{o.module}</Badge></td>
                        <td data-label="Encrypted ref"><EncCell encRef={o.encRef} /></td>
                        <td data-label="Amount" className="num">{o.amountUsd ? fmtUsd(o.amountUsd) : "—"}</td>
                        <td data-label="State"><StateChip state={o.state} /></td>
                        <td data-label="Idempotency" className="mono" style={{ fontSize: 11, color: "var(--text-faint)" }}>{o.idempotencyKey.slice(0, 14)}…</td>
                        <td data-label="Settlement" className="mono" style={{ fontSize: 11, color: o.txRef ? "var(--iris)" : "var(--text-faint)" }}>
                          {o.txRef ?? "—"} {o.txRef ? <SimBadge /> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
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
                <table className="tbl cardify">
                  <thead><tr><th>Scope</th><th>Granted to</th><th>Granted by</th><th>Expires</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {state.disclosures.map((d) => (
                      <tr key={d.id}>
                        <td data-label="Scope" style={{ maxWidth: 320 }}>{d.scope}<div style={{ fontSize: 11, color: "var(--text-faint)" }}>{d.note}</div></td>
                        <td data-label="Granted to">{d.grantedTo}</td>
                        <td data-label="Granted by" style={{ color: "var(--text-muted)" }}>{d.grantedBy}</td>
                        <td data-label="Expires" className="num" style={{ fontSize: 11.5 }}>{fmtDateTime(d.expiresAt)}</td>
                        <td data-label="Status"><Badge variant={d.status === "active" ? "verified" : "default"}>{d.status}</Badge></td>
                        <td data-label="Actions" className="right">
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

      {/* asset drill-down drawer */}
      <Drawer open={drill !== null} onClose={() => setDrill(null)} title={drill ? `${drill.symbol} — treasury record` : ""} subtitle="Drill-down · encrypted record remains sealed">
        {drill ? (
          <div className="stack-3">
            <KV rows={[
              ["Name", drill.name],
              ["Chain", drill.chain],
              ["Classification", <PrivacyBadge key="c" classification={drill.classification} />],
              ["Public on-chain balance", <span key="b" className="num">{drill.publicBalance.toLocaleString()} {drill.symbol}</span>],
              ["USD reference", <span key="r" className="num">{fmtUsd(drill.usdReference)}</span>],
              ["Encrypted record", <EncCell key="e" encRef={drill.encRef} shimmer />],
              ["Share of composition", <span key="s" className="num">{totalUsd > 0 ? `${Math.round((drill.usdReference / totalUsd) * 100)}%` : "—"}</span>],
            ]} />
            <div className="panel-title" style={{ marginTop: 6 }}>Recent module activity</div>
            {state.operations.slice(0, 4).map((o) => (
              <div key={o.id} className="spread" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8, fontSize: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 650 }}>{o.title}</div>
                  <div style={{ fontSize: 11, color: "var(--text-faint)" }}>{fmtDateTime(o.updatedAt)}</div>
                </div>
                <StateChip state={o.state} />
              </div>
            ))}
            <div className="row" style={{ gap: 8, marginTop: 4 }}>
              <button className="btn sm primary" onClick={() => { actions.grantDisclosure({ scope: `Aggregate composition of ${drill.symbol} treasury record`, grantedTo: `${ws.currentUser.name} (session)`, days: 7, note: "Drill-down aggregate view." }); setDrill(null); }}>Request aggregate disclosure</button>
              <button className="btn sm ghost" onClick={() => setDrill(null)}>Close</button>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-faint)" }}>Disclosure grants are scoped, time-boxed and recorded in the audit evidence trail{cn(" ")}</div>
          </div>
        ) : null}
      </Drawer>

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
          <div className="mono" style={{ fontSize: 10.5, color: "var(--text-faint)", wordBreak: "break-all" }}>payload commitment: {simRef(`budget:${bName}:${bAmount}`)}</div>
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
          <div className="mono" style={{ fontSize: 10.5, color: "var(--text-faint)", wordBreak: "break-all" }}>
            client payload → handle {simRef(`op:${oTitle}:${oAmount}`).slice(0, 30)}… · proof attached · <span style={{ color: "var(--warning)" }}>AES-GCM stand-in, not FHE</span>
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
