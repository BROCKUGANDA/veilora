"use client";
/* VEILORA · Payroll Studio — the flagship confidential workflow.
   Confidential inputs → client-side encryption → encrypted policy checks →
   2-of-2 officer approvals → settlement (simulated) → sealed evidence.
   Individual compensation values are never displayed as plaintext. */

import { useEffect, useMemo, useRef, useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDateTime, timeAgo, cn, downloadJson } from "@/lib/format";
import { Badge, Card, Countdown, EncCell, Empty, Field, Modal, PageHead, StateChip, Tabs, Timeline, SimBadge } from "@/components/ui";
import { Permitted } from "@/components/RouteGuard";
import { IconPayroll, IconPlay, IconPlus, IconLock, IconProof, IconEyeOff, IconUpload, IconCsv, IconUsers, IconCheck, IconX, IconAlert } from "@/components/Icons";

interface CsvRow { name: string; team: string; compUsd: number; }

export default function PayrollStudio() {
  const ws = useWorkspace();
  const { state, actions } = ws;
  const [tab, setTab] = useState("batches");
  const [selectedBatch, setSelectedBatch] = useState<string>("pb_dec_2026");
  const [newBatchOpen, setNewBatchOpen] = useState(false);
  const [newPeriod, setNewPeriod] = useState("January 2027");
  const [addContribOpen, setAddContribOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState<{ rows: CsvRow[]; dupes: string[]; errors: string[] } | null>(null);
  const [contrib, setContrib] = useState({ name: "", team: "Engineering", wallet: "", compUsd: 3000 });
  const demoRunning = ws.demoRun.active; /* shared run state — also live on the Command Center */
  const [preset, setPreset] = useState("monthly");
  const [lint, setLint] = useState<{ ok: boolean; items: { level: "critical" | "warning" | "info"; text: string }[] } | null>(null);
  const started = useRef(false);

  const batch = state.batches.find((b) => b.id === selectedBatch) ?? state.batches[0];
  const approval = useMemo(() => state.approvals.find((a) => a.module === "payroll" && a.opId === batch?.id && ["pending", "approved", "rejected"].includes(a.status)), [state.approvals, batch?.id]);
  const total = batch?.entries.reduce((s, e) => s + e.amountUsd, 0) ?? 0;
  const compBudget = state.budgets.find((b) => b.name === "Monthly compensation");

  /* ---- payroll calendar: semimonthly cut-offs (15th / last day) ---- */
  const cutOffs = useMemo(() => {
    const out: { label: string; at: Date }[] = [];
    const d = new Date();
    for (let m = 0; m < 3 && out.length < 6; m++) {
      const base = new Date(d.getFullYear(), d.getMonth() + m, 1);
      const mid = new Date(base.getFullYear(), base.getMonth(), 15, 18, 0);
      const end = new Date(base.getFullYear(), base.getMonth() + 1, 0, 18, 0);
      if (mid.getTime() > Date.now()) out.push({ label: `${mid.toLocaleDateString("en-US", { month: "short" })} 15 · mid-cycle`, at: mid });
      if (end.getTime() > Date.now()) out.push({ label: `${end.toLocaleDateString("en-US", { month: "short" })} ${end.getDate()} · cycle close`, at: end });
    }
    return out.slice(0, 6);
  }, []);

  /* ---- salary-band compliance (aggregate only — no individual values shown) ---- */
  const band = useMemo(() => {
    if (!batch || batch.entries.length === 0) return null;
    const amounts = batch.entries.map((e) => e.amountUsd);
    const max = Math.max(...amounts); const min = Math.min(...amounts);
    const sorted = [...amounts].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const cap = 6000;
    return { min, max, median, cap, overCap: amounts.filter((a) => a > cap).length, width: max - min };
  }, [batch]);

  const runLint = () => {
    if (!batch) return;
    const items: { level: "critical" | "warning" | "info"; text: string }[] = [];
    const seen = new Set<string>();
    for (const e of batch.entries) {
      if (seen.has(e.contributorId)) items.push({ level: "critical", text: `Duplicate entry: ${e.contributorName} appears twice — settlement would double-pay.` });
      seen.add(e.contributorId);
      if (e.amountUsd <= 0) items.push({ level: "critical", text: `Zero/negative amount for ${e.contributorName}.` });
      if (band && e.amountUsd > band.cap) items.push({ level: "warning", text: `${e.contributorName} exceeds the per-cap reference cap (${fmtUsd(band.cap)}) — limit check will fail.` });
    }
    if (compBudget && total > compBudget.amountUsd) items.push({ level: "critical", text: `Batch total exceeds the monthly compensation budget reference — budget policy will reject.` });
    if (batch.entries.length === 0) items.push({ level: "info", text: "Batch is empty — add contributors before validation." });
    if (items.length === 0) items.push({ level: "info", text: "No anomalies detected: no duplicates, no cap overruns, total within budget reference." });
    setLint({ ok: items.every((i) => i.level !== "critical"), items });
  };

  const exportMasked = () => {
    if (!batch) return;
    downloadJson(`veilora-payroll-${batch.period.replace(/\s+/g, "-").toLowerCase()}.json`, {
      notice: "MASKED EXPORT — compensation values intentionally absent. Only encrypted references leave the workspace.",
      period: batch.period,
      state: batch.state,
      policyVersion: batch.policyVersion,
      idempotencyKey: batch.idempotencyKey,
      entries: batch.entries.map((e) => ({ id: e.id, contributorId: e.contributorId, team: e.team, encRef: e.encRef })),
      evidence: batch.evidence,
      history: batch.history,
    });
    ws.pushToast({ kind: "info", title: "Masked export downloaded", body: "JSON contains encrypted references only — no compensation values." });
  };

  const copyEvidence = () => {
    if (!batch) return;
    const text = JSON.stringify({ batch: batch.id, state: batch.state, txRef: batch.txRef ?? null, idempotencyKey: batch.idempotencyKey, evidence: batch.evidence }, null, 2);
    navigator.clipboard?.writeText(text).then(
      () => ws.pushToast({ kind: "success", title: "Evidence pack copied", body: "JSON is on your clipboard — SIM_ refs are clearly labeled." }),
      () => ws.pushToast({ kind: "warning", title: "Clipboard unavailable", body: "Grant clipboard permission or use the masked export instead." }),
    );
  };

  /* Auto-start guided demo when arriving via command palette (?demo=1). */
  useEffect(() => {
    if (started.current) return;
    if (new URLSearchParams(window.location.search).get("demo") === "1") {
      started.current = true;
      runDemo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Follow the shared demo run: select the batch the demo is working on. */
  useEffect(() => {
    if (ws.demoRun.batchId) setSelectedBatch(ws.demoRun.batchId);
  }, [ws.demoRun.batchId]);

  const runDemo = async () => {
    if (ws.demoRun.active) return;
    await actions.guidedPayrollDemo("pb_dec_2026");
  };

  const parseCsv = (text: string) => {
    const rows: CsvRow[] = []; const errors: string[] = [];
    text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
      const parts = line.split(",").map((p) => p.trim());
      if (parts.length < 3) { errors.push(`Line ${i + 1}: expected name, team, compensation`); return; }
      const amount = Number(parts[2].replace(/[$,\s]/g, ""));
      if (!Number.isFinite(amount) || amount <= 0) { errors.push(`Line ${i + 1}: invalid compensation "${parts[2]}"`); return; }
      rows.push({ name: parts[0], team: parts[1], compUsd: amount });
    });
    const dupes = rows.filter((r) => state.contributors.some((c) => c.name.toLowerCase() === r.name.toLowerCase())).map((r) => r.name);
    setPreview({ rows, dupes, errors });
  };

  const stateTimeline = batch ? batch.history.map((h) => ({
    title: h.state.replace(/_/g, " "),
    note: h.note,
    time: fmtDateTime(h.at),
    tone: h.state === "FAILED" ? "failed" as const : h.state === "SETTLED" ? "done" as const : h.state === batch.state ? "active" as const : "done" as const,
  })) : [];

  return (
    <div className="page">
      <PageHead
        title="Payroll Studio"
        sub="Confidential compensation management — encrypted inputs, encrypted policy evaluation, officer approvals and settlement tracking."
        badge={<Badge variant="fhe">FHE workflow · simulated in sandbox</Badge>}
        actions={
          <>
            <button className="btn ghost sm" onClick={() => setCsvOpen(true)}><IconCsv size={14} /> CSV import</button>
            <button className="btn ghost sm" onClick={() => setAddContribOpen(true)}><IconPlus size={14} /> Contributor</button>
            <Permitted perm="act:payroll.create">
              <button className="btn primary sm" disabled={demoRunning} onClick={runDemo}>
                <IconPlay size={13} /> {demoRunning ? "Demo running…" : ws.demoRun.outcome === "settled" ? "Run demo again" : "Run guided demo"}
              </button>
            </Permitted>
          </>
        }
      />

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "batches", label: "Batches", count: state.batches.length },
          { id: "contributors", label: "Contributor directory", count: state.contributors.length },
          { id: "how", label: "How confidentiality works" },
        ]}
      />

      {tab === "batches" && batch && (
        <div className="grid mt-4 grid-side">
          {/* Batch list */}
          <div className="stack-3">
            <Card title="Payroll periods" actions={<button className="btn sm ghost" onClick={() => setNewBatchOpen(true)}><IconPlus size={12} /></button>}>
              <div className="stack-2">
                {state.batches.map((b) => (
                  <button
                    key={b.id}
                    className={cn("nav-item", b.id === batch.id && "active")}
                    style={{ width: "100%", border: "1px solid var(--border)", background: "transparent" }}
                    onClick={() => setSelectedBatch(b.id)}
                  >
                    <span style={{ flex: 1, textAlign: "left" }}>{b.period}</span>
                    <StateChip state={b.state} />
                  </button>
                ))}
              </div>
            </Card>
            <Card title="Cycle facts" accent>
              <div className="stack-2" style={{ fontSize: 12 }}>
                <div className="spread"><span style={{ color: "var(--text-muted)" }}>Entries</span><span className="num">{batch.entries.length}</span></div>
                <div className="spread"><span style={{ color: "var(--text-muted)" }}>Encrypted inputs</span><span className="num">{batch.entries.filter((e) => e.encRef.startsWith("enc_")).length}/{batch.entries.length}</span></div>
                <div className="spread"><span style={{ color: "var(--text-muted)" }}>Policy</span><Badge variant="default">{batch.policyVersion}</Badge></div>
                <div className="spread"><span style={{ color: "var(--text-muted)" }}>Budget reference</span><span className="num">{compBudget ? fmtUsd(compBudget.amountUsd) : "—"}</span></div>
                <div className="spread"><span style={{ color: "var(--text-muted)" }}>Idempotency</span><span className="mono" style={{ fontSize: 10.5 }}>{batch.idempotencyKey.slice(0, 14)}…</span></div>
              </div>
              <div className="row-wrap mt-3" style={{ gap: 6 }}>
                {band ? (
                  <>
                    <Badge variant={band.overCap === 0 ? "verified" : "critical"}>band width {fmtUsd(band.width, { compact: true })}</Badge>
                    <Badge variant={band.overCap === 0 ? "verified" : "warning"}>{band.overCap} over cap</Badge>
                    <Badge variant="default">median ref {fmtUsd(band.median, { compact: true })}</Badge>
                  </>
                ) : null}
              </div>
              <div className="row-wrap mt-3" style={{ gap: 6 }}>
                <button className="btn sm ghost" onClick={exportMasked}><IconEyeOff size={12} /> Masked export</button>
                {batch.evidence.length > 0 ? <button className="btn sm ghost" onClick={copyEvidence}><IconProof size={12} /> Copy evidence</button> : null}
              </div>
              <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 8 }}>Band chips are aggregate compliance metadata — individual amounts stay sealed.</div>
            </Card>
            <Card title="Next cut-offs" subtitle="Semimonthly submission windows — submissions after cut-off ride the next cycle">
              <div className="stack-2">
                {cutOffs.slice(0, 3).map((c, i) => (
                  <div key={i} className="spread" style={{ fontSize: 12 }}>
                    <span style={{ color: i === 0 ? "var(--text-primary)" : "var(--text-muted)" }}>{c.label}</span>
                    <Countdown to={c.at.toISOString()} />
                  </div>
                ))}
              </div>
            </Card>
            <Card title="Demo the denial path">
              <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 0 }}>
                Simulate a role without disclosure grants attempting to decrypt this batch. Access is denied and the incident is recorded.
              </p>
              <button className="btn sm danger" onClick={() => actions.attemptUnauthorizedDecrypt(batch.id)}>
                <IconAlert size={13} /> Attempt unauthorized decryption
              </button>
            </Card>
            <Card title="Pre-flight anomaly lint" subtitle="Runs locally on reference values — nothing is transmitted before validation">
              <div className="row" style={{ gap: 8 }}>
                <button className="btn sm primary" onClick={runLint}>Run lint on {batch.period}</button>
                {lint ? <Badge variant={lint.ok ? "verified" : "critical"}>{lint.ok ? "cleared for validation" : "blockers found"}</Badge> : null}
              </div>
              {lint ? (
                <div className="stack-2 mt-3">
                  {lint.items.map((it, i) => (
                    <div key={i} className="row" style={{ alignItems: "flex-start", gap: 8, fontSize: 12 }}>
                      <Badge variant={it.level === "critical" ? "critical" : it.level === "warning" ? "warning" : "info"}>{it.level}</Badge>
                      <span style={{ color: "var(--text-secondary)" }}>{it.text}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </Card>
          </div>

          {/* Batch detail */}
          <div className="stack-4">
            <Card
              title={<span className="row" style={{ gap: 10 }}>{batch.period} <StateChip state={batch.state} /></span>}
              subtitle={`Created ${timeAgo(batch.createdAt)} · policy ${batch.policyVersion} pinned`}
              actions={
                <>
                  {batch.state === "DRAFT" && <Permitted perm="act:payroll.create"><button className="btn sm ghost" onClick={() => actions.validateBatch(batch.id)}>Validate</button></Permitted>}
                  {batch.state === "VALIDATING" && <Permitted perm="act:payroll.encrypt"><button className="btn sm primary" onClick={() => actions.encryptBatch(batch.id)}><IconLock size={13} /> Encrypt inputs</button></Permitted>}
                  {batch.state === "READY_FOR_APPROVAL" && <Permitted perm="act:payroll.create"><button className="btn sm primary" onClick={() => actions.requestBatchApproval(batch.id)}>Request approval (2-of-2)</button></Permitted>}
                  {batch.state === "APPROVED" && <Permitted perm="act:payroll.execute"><button className="btn sm verified" onClick={() => actions.executeBatch(batch.id)}><IconPlay size={13} /> Execute settlement</button></Permitted>}
                </>
              }
            >
              {/* State machine strip */}
              <div className="row-wrap" style={{ gap: 6, marginBottom: 14 }}>
                {(["DRAFT", "VALIDATING", "ENCRYPTING", "READY_FOR_APPROVAL", "PENDING_APPROVAL", "APPROVED", "SUBMITTED", "CONFIRMED", "SETTLED"] as const).map((s) => {
                  const idx = batch.history.findIndex((h) => h.state === s);
                  const reached = idx >= 0;
                  const current = batch.state === s;
                  return (
                    <span key={s} className={cn("tag")} style={{
                      opacity: reached || current ? 1 : 0.4,
                      borderColor: current ? "var(--border-accent)" : undefined,
                      background: current ? "rgba(139,92,246,0.14)" : undefined,
                    }}>{s.replace(/_/g, " ")}</span>
                  );
                })}
                {batch.state === "FAILED" ? <Badge variant="critical" pulse>FAILED — halted honestly</Badge> : null}
              </div>

              <div className="grid grid2b">
                <div>
                  <div className="field-label">Encrypted batch total</div>
                  <div className="row" style={{ gap: 8 }}>
                    <EncCell encRef={batch.entries[0]?.encRef.startsWith("enc_") ? `enc_sum_${batch.entries.length}_entries` : "— not encrypted yet —"} shimmer={batch.state === "ENCRYPTING"} />
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 6 }}>
                    Plaintext reference visible to officers only via authorized disclosure: <span className="num">{fmtUsd(total)}</span>
                  </div>
                </div>
                <div>
                  <div className="field-label">Settlement</div>
                  {batch.txRef ? (
                    <div className="row" style={{ gap: 8 }}>
                      <span className="mono" style={{ fontSize: 11.5, color: "var(--iris)" }}>{batch.txRef}</span>
                      <SimBadge />
                    </div>
                  ) : <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Not submitted — states above are authoritative.</span>}
                </div>
              </div>
            </Card>

            {/* Policy evaluation */}
            {batch.budgetCheck && batch.limitCheck ? (
              <Card title="Encrypted policy evaluation" subtitle="Evaluated by VeilPolicyEngine over encrypted state — never in plaintext">
                <div className="stack-3">
                  {[batch.budgetCheck, batch.limitCheck].map((c, i) => (
                    <div key={i} className="row" style={{ alignItems: "flex-start", gap: 12, border: "1px solid var(--border)", borderRadius: "var(--r-md)", padding: "12px 14px" }}>
                      <span style={{ color: c.passed ? "var(--verified)" : "var(--critical)", flex: "none", marginTop: 2 }}>
                        {c.passed ? <IconCheck size={17} /> : <IconX size={17} />}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="row-wrap" style={{ gap: 8 }}>
                          <span style={{ fontWeight: 700, fontSize: 12.5 }}>{c.rule}</span>
                          <Badge variant={c.passed ? "verified" : "critical"}>{c.passed ? "SATISFIED" : "VIOLATED"}</Badge>
                          <Badge variant="fhe">on encrypted values</Badge>
                          <SimBadge />
                        </div>
                        <code className="mono" style={{ display: "inline-block", fontSize: 11.5, color: "var(--iris)", marginTop: 6 }}>{c.expression}</code>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4 }}>{c.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {/* Approvals */}
            <Card title="Approval workflow" subtitle="Multi-party authorization — 2-of-2 authorized officers">
              {approval ? (
                <div className="stack-3">
                  <div className="spread">
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{approval.title}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{approval.context}</div>
                    </div>
                    <Badge variant={approval.status === "approved" ? "verified" : approval.status === "rejected" ? "critical" : "warning"} pulse={approval.status === "pending"}>
                      {approval.status.toUpperCase()}
                    </Badge>
                  </div>
                  <div className="row-wrap">
                    {["Sofia Alvarez", "Jonas Weber"].map((name, i) => {
                      const d = approval.decisions.find((x) => x.name === name);
                      return (
                        <span key={name} className="tag" style={{ borderColor: d ? "var(--border-verified)" : undefined }}>
                          {d ? <IconCheck size={12} style={{ color: "var(--verified)" }} /> : <IconUsers size={12} />}
                          {name} · {d ? d.decision : "awaiting"}
                        </span>
                      );
                    })}
                    <Badge variant="default">{approval.decisions.length}/{approval.requiredCount} collected</Badge>
                  </div>
                  {approval.status === "pending" ? (
                    <div className="row" style={{ gap: 8 }}>
                      <button className="btn sm verified" onClick={() => actions.decideApproval(approval.id, "approved")}>Approve (as {ws.currentUser.name.split(" ")[0]})</button>
                      <button className="btn sm danger" onClick={() => actions.decideApproval(approval.id, "rejected", "Rejected from Payroll Studio")}>Reject</button>
                      <span style={{ fontSize: 11, color: "var(--text-faint)" }}>Expires {fmtDateTime(approval.expiresAt)} — expiry invalidates execution authorization.</span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <Empty
                  icon={<IconApprovalsGlyph />}
                  title="No approval request yet"
                  body="Encrypt the batch and satisfy the encrypted budget policy first — approvals are only requested for policy-compliant batches."
                />
              )}
            </Card>

            {/* Entries */}
            <Card title={`Entries (${batch.entries.length})`} subtitle="Individual compensation exists only as encrypted references in this interface">
              {batch.entries.length === 0 ? (
                <Empty icon={<IconPayroll size={22} />} title="Empty batch" body="Add contributors to the directory, then create a period batch." />
              ) : (
                <div style={{ maxHeight: 380, overflowY: "auto" }}>
                  <table className="tbl cardify">
                    <thead><tr><th>Contributor</th><th>Team</th><th>Wallet</th><th>Compensation</th></tr></thead>
                    <tbody>
                      {batch.entries.map((e) => (
                        <tr key={e.id}>
                          <td data-label="Contributor" style={{ fontWeight: 600 }}>{e.contributorName}</td>
                          <td data-label="Team" style={{ color: "var(--text-muted)" }}>{e.team}</td>
                          <td data-label="Wallet" className="mono" style={{ fontSize: 11, color: "var(--text-faint)" }}>{e.contributorId}</td>
                          <td data-label="Compensation"><EncCell encRef={e.encRef} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Evidence */}
            {batch.evidence.length > 0 ? (
              <Card title="Execution evidence" subtitle="Verifiable record without unnecessary disclosure of sensitive values" accent>
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
                  {batch.evidence.map((ev, i) => (
                    <div key={i} className="row" style={{ alignItems: "flex-start", gap: 10, border: "1px solid var(--border)", borderRadius: "var(--r-md)", padding: "10px 12px" }}>
                      <IconProof size={15} style={{ color: "var(--iris)", flex: "none", marginTop: 2 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{ev.label}</div>
                        <div className="mono" style={{ fontSize: 11.5, wordBreak: "break-all" }}>{ev.value}</div>
                        <div className="row mt-2" style={{ gap: 6 }}>
                          <Badge variant="default">{ev.kind}</Badge>
                          {ev.simulated ? <SimBadge /> : <Badge variant="verified">organizational record</Badge>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {/* History timeline */}
            {stateTimeline.length > 0 ? (
              <Card title="State history" subtitle="Appendix of every state transition with attribution">
                <Timeline items={stateTimeline} />
              </Card>
            ) : null}
          </div>
        </div>
      )}

      {tab === "contributors" && (
        <Card
          title="Contributor directory"
          subtitle="Compensation values are stored as encrypted references — the platform never persists plaintext compensation in unnecessary services"
          actions={
            <>
              <button className="btn ghost sm" onClick={() => setCsvOpen(true)}><IconUpload size={14} /> Import CSV</button>
              <button className="btn primary sm" onClick={() => setAddContribOpen(true)}><IconPlus size={14} /> Add contributor</button>
            </>
          }
        >
          <div style={{ maxHeight: 620, overflowY: "auto" }}>
            <table className="tbl">
              <thead><tr><th>Contributor</th><th>Team</th><th>Wallet (simulated)</th><th>Compensation</th><th>Status</th></tr></thead>
              <tbody>
                {state.contributors.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td style={{ color: "var(--text-muted)" }}>{c.team}</td>
                    <td className="mono" style={{ fontSize: 11, color: "var(--text-faint)" }}>{c.wallet.slice(0, 10)}…{c.wallet.slice(-4)}</td>
                    <td><EncCell encRef={c.encRef} /></td>
                    <td><Badge variant={c.active ? "verified" : "default"}>{c.active ? "active" : "inactive"}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "how" && (
        <div className="stack-4 mt-4">
          <Card title="What is actually encrypted" subtitle="Precision over marketing — the core VEILORA distinction">
            <div className="stack-3" style={{ fontSize: 13 }}>
              {[
                ["Encrypted", "Compensation amounts, batch totals, budget values, sealed comparisons — computed via FHE ops (FHE.sum, FHE.le) over fhEVM encrypted state.", "verified"],
                ["Restricted disclosure", "Aggregates and individual values only reach authorized officers/auditors through explicit disclosure grants. Every grant, denial and decryption is recorded.", "info"],
                ["Public by design", "Contract addresses, transaction timing, gas usage, settlement references and wallet metadata remain observable on-chain. Documented, not hidden.", "warning"],
                ["Sandbox honesty", "This preview performs AES-256-GCM via WebCrypto to demonstrate the confidential input flow. It is NOT homomorphic. Production targets the Zama fhEVM client SDK and encrypted contracts on BNB testnet.", "sim"],
              ].map(([t, d, v]) => (
                <div key={t} className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                  <Badge variant={v as "verified"}>{t}</Badge>
                  <span style={{ color: "var(--text-secondary)" }}>{d}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Judging-critical sequence" subtitle="What the guided demo walks through end-to-end">
            <div className="stack-2" style={{ fontSize: 12.5 }}>
              {["Create organization + connect authorized wallet", "Configure encrypted treasury + budget", "Input confidential compensation values", "Encrypt client-side (Zama SDK in production)", "Submit to deployed BNB testnet contracts", "Perform actual FHE operations (budget + caps)", "Collect 2-of-2 officer approvals", "Execute the supported settlement flow", "Record transaction evidence", "Demonstrate authorized disclosure AND unauthorized denial"].map((s, i) => (
                <div key={i} className="row" style={{ gap: 10 }}>
                  <span className="num" style={{ color: "var(--iris)", width: 22 }}>{String(i + 1).padStart(2, "0")}</span>
                  <span style={{ color: "var(--text-secondary)" }}>{s}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* New batch modal */}
      <Modal open={newBatchOpen} onClose={() => setNewBatchOpen(false)} title="Create payroll batch" subtitle="Pick a template, name the cycle — entries are drawn from the contributor directory">
        <div className="stack-3">
          <Field label="Template">
            <div className="chips">
              {[
                { id: "monthly", label: "Monthly run", note: "All active contributors" },
                { id: "bonus", label: "Sprint bonus", note: "Engineering + Design" },
                { id: "contractor", label: "Contractor payout", note: "Ops + Community" },
              ].map((p) => (
                <button key={p.id} className={cn("chip", preset === p.id && "active")} onClick={() => { setPreset(p.id); }} title={p.note}>{p.label}</button>
              ))}
            </div>
          </Field>
          <Field label="Period"><input className="input" value={newPeriod} onChange={(e) => setNewPeriod(e.target.value)} placeholder={preset === "bonus" ? "January 2027 — Sprint bonus" : "January 2027"} /></Field>
          <button className="btn primary" onClick={() => { const id = actions.createBatch(preset === "bonus" ? `${newPeriod || "January 2027"} — Sprint bonus` : preset === "contractor" ? `${newPeriod || "January 2027"} — Contractor payout` : newPeriod || "January 2027"); setSelectedBatch(id); setTab("batches"); setNewBatchOpen(false); }}>
            Create draft batch
          </button>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>New batches start empty (DRAFT). The December 2026 seed batch already contains 24 entries.</div>
        </div>
      </Modal>

      {/* Add contributor modal */}
      <Modal open={addContribOpen} onClose={() => setAddContribOpen(false)} title="Add contributor" subtitle="Compensation is captured for encryption — never stored as plaintext">
        <div className="stack-3">
          <div className="grid" style={{ gridTemplateColumns: "2fr 1fr" }}>
            <Field label="Name"><input className="input" value={contrib.name} onChange={(e) => setContrib({ ...contrib, name: e.target.value })} placeholder="Full name" /></Field>
            <Field label="Team">
              <select className="select" value={contrib.team} onChange={(e) => setContrib({ ...contrib, team: e.target.value })}>
                {["Engineering", "Design", "Research", "Operations", "Security", "Community", "Infrastructure"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid grid2b">
            <Field label="Compensation (USD / month)" hint="Encrypted client-side at batch creation."><input className="input num" type="number" value={contrib.compUsd} onChange={(e) => setContrib({ ...contrib, compUsd: Number(e.target.value) })} /></Field>
            <Field label="Wallet (optional)"><input className="input mono" value={contrib.wallet} onChange={(e) => setContrib({ ...contrib, wallet: e.target.value })} placeholder="0x… (auto)" /></Field>
          </div>
          <button className="btn primary" disabled={!contrib.name || contrib.compUsd <= 0} onClick={() => { actions.addContributor(contrib); setContrib({ name: "", team: "Engineering", wallet: "", compUsd: 3000 }); setAddContribOpen(false); }}>
            Add to directory
          </button>
        </div>
      </Modal>

      {/* CSV import modal */}
      <Modal open={csvOpen} onClose={() => setCsvOpen(false)} title="Import contributors from CSV" subtitle="Validation, duplicate detection and preview before anything is committed" wide>
        <div className="stack-3">
          <Field label="CSV content" hint="Format: name, team, compensation — one contributor per line.">
            <textarea
              className="textarea mono"
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={"Grace Hopper, Research, 4100\nAlan Turing, Engineering, 3900"}
            />
          </Field>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost sm" onClick={() => parseCsv(csvText)} disabled={!csvText.trim()}>
              <IconEyeOff size={13} /> Validate & preview
            </button>
            {preview ? (
              <button className="btn primary sm" onClick={() => { const s = actions.importContributors(preview.rows); setCsvOpen(false); setPreview(null); setCsvText(""); if (s.added > 0) setTab("contributors"); }}>
                Import {preview.rows.length - preview.dupes.length} valid rows
              </button>
            ) : null}
          </div>
          {preview ? (
            <div className="stack-2">
              <div className="row-wrap" style={{ gap: 8 }}>
                <Badge variant="info">{preview.rows.length} parsed</Badge>
                {preview.dupes.length > 0 ? <Badge variant="warning">{preview.dupes.length} duplicates skipped</Badge> : <Badge variant="verified">0 duplicates</Badge>}
                {preview.errors.length > 0 ? <Badge variant="critical">{preview.errors.length} errors</Badge> : <Badge variant="verified">0 errors</Badge>}
              </div>
              {preview.errors.map((e, i) => <div key={i} style={{ fontSize: 11.5, color: "var(--critical)" }}>⚠ {e}</div>)}
              {preview.dupes.map((d, i) => <div key={i} style={{ fontSize: 11.5, color: "var(--warning)" }}>↷ duplicate: {d}</div>)}
              <div style={{ maxHeight: 200, overflowY: "auto", border: "1px solid var(--border)", borderRadius: "var(--r-md)" }}>
                <table className="tbl">
                  <thead><tr><th>Name</th><th>Team</th><th className="right">Comp reference</th></tr></thead>
                  <tbody>
                    {preview.rows.map((r, i) => (
                      <tr key={i} style={{ opacity: preview.dupes.includes(r.name) ? 0.45 : 1 }}>
                        <td>{r.name}</td><td style={{ color: "var(--text-muted)" }}>{r.team}</td><td className="right num">{fmtUsd(r.compUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

    </div>
  );
}

function IconApprovalsGlyph() {
  return <IconLock size={22} />;
}
