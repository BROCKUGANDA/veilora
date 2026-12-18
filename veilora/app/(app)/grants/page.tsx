"use client";

import { useMemo, useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDate, cn } from "@/lib/format";
import { Badge, Card, Empty, Field, Modal, PageHead, Progress, SimBadge, Tabs } from "@/components/ui";
import { Bars } from "@/components/charts";
import { IconGrants, IconLock, IconPlus, IconProof, IconCheck, IconX, IconEyeOff } from "@/components/Icons";

const STAGES = [
  { id: "submitted", label: "Submitted" },
  { id: "review", label: "In review" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
] as const;

export default function GrantsPage() {
  const { state, actions } = useWorkspace();
  const [programId, setProgramId] = useState(state.programs[0]?.id ?? "");
  const program = state.programs.find((p) => p.id === programId) ?? state.programs[0];
  const [view, setView] = useState("table");
  const [reviewApp, setReviewApp] = useState<string | null>(null);
  const [score, setScore] = useState(7);
  const [progOpen, setProgOpen] = useState(false);
  const [intakeOpen, setIntakeOpen] = useState(false);
  /* program wizard */
  const [pName, setPName] = useState(""); const [pDesc, setPDesc] = useState(""); const [pTotal, setPTotal] = useState(150000);
  const [pElig, setPElig] = useState("open-source contributors, 12+ months activity");
  /* intake */
  const [iApplicant, setIApplicant] = useState(""); const [iTitle, setITitle] = useState(""); const [iSummary, setISummary] = useState(""); const [iAsk, setIAsk] = useState(25000);

  const analytics = useMemo(() => {
    if (!program) return { count: 0, approvalRate: 0, avgAsk: 0, avgScore: 0 };
    const apps = program.applications;
    const decided = apps.filter((a) => a.status === "approved" || a.status === "rejected");
    return {
      count: apps.length,
      approvalRate: decided.length ? Math.round((apps.filter((a) => a.status === "approved").length / decided.length) * 100) : 0,
      avgAsk: apps.length ? Math.round(apps.reduce((s, a) => s + a.requestedUsd, 0) / apps.length) : 0,
      avgScore: apps.filter((a) => a.score != null).length
        ? Number((apps.filter((a) => a.score != null).reduce((s, a) => s + (a.score ?? 0), 0) / apps.filter((a) => a.score != null).length).toFixed(1))
        : 0,
    };
  }, [program]);

  if (!program) return <div className="page"><Empty title="No grant programs" body="Create a program to begin." /></div>;

  const allocated = program.applications.filter((a) => a.status === "approved").reduce((s, a) => s + (a.allocatedUsd ?? 0), 0);
  const disbursed = program.applications.flatMap((a) => a.milestones).filter((m) => m.status === "disbursed").reduce((s, m) => s + m.amountUsd, 0);

  /* milestone readiness gates — same policy the engine enforces */
  const milestoneGates = (m: { status: string }, appScore?: number, allocatedUsd?: number) => ([
    { label: "sealed score recorded", ok: appScore != null },
    { label: "allocation within envelope", ok: (allocatedUsd ?? 0) > 0 && allocated + (allocatedUsd ?? 0) <= program.totalUsd * 1.1 },
    { label: "milestone unlocked by policy", ok: m.status !== "locked" },
  ]);

  return (
    <div className="page">
      <PageHead
        title="Veil Grants"
        sub="Private applications, encrypted allocations, milestone-based disbursement and selective verification."
        badge={<Badge variant="encrypted"><IconLock size={11} /> allocations encrypted</Badge>}
        actions={
          <>
            <button className="btn ghost sm" onClick={() => setIntakeOpen(true)}><IconEyeOff size={14} /> Record application</button>
            <button className="btn primary sm" onClick={() => setProgOpen(true)}><IconPlus size={14} /> New program</button>
          </>
        }
      />

      {state.programs.length > 1 ? (
        <Tabs active={programId} onChange={setProgramId} tabs={state.programs.map((p) => ({ id: p.id, label: p.name, count: p.applications.length }))} />
      ) : null}

      <div className="grid mt-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <div className="card kpi"><div className="kpi-label">Program</div><div style={{ fontWeight: 700, fontSize: 16 }}>{program.name}</div><div className="kpi-delta">{program.applications.length} applications · created {fmtDate(program.createdAt)}</div></div>
        <div className="card kpi"><div className="kpi-label">Program size</div><div className="kpi-value">{fmtUsd(program.totalUsd, { compact: true })}</div><div className="kpi-delta">encrypted program envelope</div></div>
        <div className="card kpi"><div className="kpi-label">Allocated</div><div className="kpi-value">{fmtUsd(allocated, { compact: true })}</div><div className="progress mt-2"><i style={{ width: `${Math.min(100, (allocated / program.totalUsd) * 100)}%` }} /></div></div>
        <div className="card kpi"><div className="kpi-label">Disbursed</div><div className="kpi-value">{fmtUsd(disbursed, { compact: true })}</div><div className="kpi-delta">milestone-gated, policy grant-v1.4</div></div>
      </div>

      <div className="grid mt-4 grid-aside">
        <div className="stack-4">
          <Card
            title="Pipeline"
            subtitle="Sealed review workflow — scores are organizational records, beneficiary financials stay private"
            actions={<Tabs active={view} onChange={setView} tabs={[{ id: "table", label: "Table" }, { id: "board", label: "Board" }]} />}
          >
            {view === "table" ? (
              <div style={{ overflowX: "auto" }}>
                <table className="tbl cardify">
                  <thead>
                    <tr><th>Applicant</th><th>Proposal</th><th className="right">Requested</th><th>Status</th><th>Score</th><th className="right">Actions</th></tr>
                  </thead>
                  <tbody>
                    {program.applications.map((a) => (
                      <tr key={a.id}>
                        <td data-label="Applicant" style={{ fontWeight: 600 }}>{a.applicant}</td>
                        <td data-label="Proposal" style={{ maxWidth: 260 }}>
                          {a.title}
                          <div style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.summary}</div>
                        </td>
                        <td data-label="Requested" className="right num">{fmtUsd(a.requestedUsd, { compact: true })}</td>
                        <td data-label="Status">
                          <Badge variant={a.status === "approved" ? "verified" : a.status === "rejected" ? "critical" : a.status === "review" ? "info" : "default"}>{a.status}</Badge>
                        </td>
                        <td data-label="Score" className="num">{a.score != null ? `${a.score.toFixed(1)}/10` : "—"}</td>
                        <td data-label="Actions" className="right">
                          <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                            {a.status === "submitted" ? <button className="btn sm ghost" onClick={() => { setReviewApp(a.id); setScore(7); }}>Review</button> : null}
                            {a.status !== "approved" && a.status !== "rejected" ? (
                              <>
                                <button className="btn sm verified" onClick={() => actions.setApplicationStatus(program.id, a.id, "approved")}><IconCheck size={12} /></button>
                                <button className="btn sm danger" onClick={() => actions.setApplicationStatus(program.id, a.id, "rejected")}><IconX size={12} /></button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="board">
                {STAGES.map((s) => {
                  const items = program.applications.filter((a) => a.status === s.id);
                  return (
                    <div key={s.id} className="board-col">
                      <div className="board-col-head"><span>{s.label}</span><span className="num">{items.length}</span></div>
                      {items.map((a) => (
                        <button key={a.id} className="board-card" onClick={() => { if (a.status === "submitted") { setReviewApp(a.id); setScore(7); } }}>
                          <div className="bc-t">{a.title}</div>
                          <div className="bc-m">{a.applicant} · {fmtUsd(a.requestedUsd, { compact: true })}{a.score != null ? ` · ${a.score.toFixed(1)}/10` : ""}</div>
                        </button>
                      ))}
                      {items.length === 0 ? <div style={{ fontSize: 11, color: "var(--text-faint)", padding: "4px 2px" }}>empty</div> : null}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {program.applications.filter((a) => a.status === "approved").map((a) => (
            <Card
              key={a.id}
              title={`Milestones — ${a.applicant}`}
              subtitle={`Encrypted allocation ${a.allocationEncRef} · ${fmtUsd(a.allocatedUsd ?? 0)} reference`}
              actions={a.milestones[0]?.status === "disbursed" ? <SimBadge /> : undefined}
            >
              <div className="stack-3">
                {a.milestones.map((m) => {
                  const gates = milestoneGates(m, a.score, a.allocatedUsd);
                  const ready = gates.every((g) => g.ok);
                  return (
                    <div key={m.id} className="stack-2" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 12 }}>
                      <div className="row" style={{ gap: 12 }}>
                        <span style={{ color: m.status === "disbursed" ? "var(--verified)" : m.status === "ready" ? "var(--iris)" : "var(--text-faint)" }}>
                          <IconProof size={17} />
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="spread">
                            <span style={{ fontWeight: 600, fontSize: 12.5 }}>{m.name}</span>
                            <span className="num" style={{ fontSize: 12 }}>{fmtUsd(m.amountUsd)}</span>
                          </div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Due {fmtDate(m.dueAt)}</div>
                        </div>
                        <Badge variant={m.status === "disbursed" ? "verified" : m.status === "ready" ? "fhe" : "default"}>{m.status}</Badge>
                        <button className="btn sm primary" disabled={!ready} onClick={() => actions.disburseMilestone(program.id, a.id, m.id)}>
                          Disburse
                        </button>
                      </div>
                      <div className="row-wrap" style={{ gap: 5, paddingLeft: 30 }}>
                        {gates.map((g) => (
                          <span key={g.label} className="tag" style={{ borderColor: g.ok ? "var(--border-verified)" : "var(--border)", opacity: g.ok ? 1 : 0.55, fontSize: 10 }}>
                            {g.ok ? <IconCheck size={11} style={{ color: "var(--verified)" }} /> : <IconX size={11} style={{ color: "var(--text-faint)" }} />}
                            {g.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
                <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
                  Gating: FHE.ge(milestoneProgress, 1) → allowDisburse — locked milestones are blocked by the policy engine, not by the UI.
                </div>
              </div>
            </Card>
          ))}
        </div>

        <div className="stack-4">
          <Card title="Outcome analytics" subtitle="Aggregate only — applicant-level amounts stay sealed">
            <Bars items={[
              { label: "Approval rate", value: analytics.approvalRate, color: "var(--verified)" },
              { label: "Avg ask ÷ 1k", value: Math.round(analytics.avgAsk / 1000), color: "var(--amethyst)" },
              { label: "Avg score × 10", value: Math.round(analytics.avgScore * 10), color: "var(--iris)" },
              { label: "Envelope used %", value: Math.round((allocated / program.totalUsd) * 100), color: "var(--information)" },
            ]} />
            <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 8 }}>{analytics.count} applications · aggregates computed over sealed review records.</div>
          </Card>

          <Card title="Eligibility rules" subtitle="Verified during review; outcomes only are recorded">
            <div className="stack-2">
              {program.eligibility.map((e, i) => (
                <div key={i} className="row" style={{ gap: 10, alignItems: "flex-start" }}>
                  <IconCheck size={14} style={{ color: "var(--verified)", flex: "none", marginTop: 3 }} />
                  <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{e}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Privacy-aware impact report" accent>
            <div className="stack-2" style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
              <div className="row" style={{ gap: 8 }}><IconEyeOff size={14} style={{ color: "var(--iris)" }} /> Aggregate funding outcomes only</div>
              <div className="row" style={{ gap: 8 }}><IconLock size={14} style={{ color: "var(--iris)" }} /> Individual allocations remain encrypted</div>
              <div className="row" style={{ gap: 8 }}><IconProof size={14} style={{ color: "var(--iris)" }} /> Milestone completion is verifiable evidence</div>
            </div>
            <div className="mt-3 stack-2" style={{ fontSize: 12 }}>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Programs</span><span className="num">{state.programs.length}</span></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Approved recipients</span><span className="num">{program.applications.filter((a) => a.status === "approved").length}</span></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Milestones completed</span><span className="num">{program.applications.flatMap((a) => a.milestones).filter((m) => m.status === "disbursed").length}</span></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Beneficiary amounts published</span><span className="num">0</span></div>
            </div>
          </Card>

          <Card title="Second engine scenario" subtitle="Same confidential engine, different domain">
            <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 0 }}>
              This module shares the treasury&apos;s encryption, policy and approval infrastructure — demonstrating that
              one confidential execution engine powers payroll <em>and</em> grant allocations.
            </p>
            <div style={{ fontSize: 12 }}>
              {program.applications.some((a) => a.status === "approved") ? (
                <Badge variant="verified">Engine reuse: verified by settlement evidence</Badge>
              ) : (
                <Empty icon={<IconGrants size={20} />} title="Approve an application" body="Approve an application to create an encrypted allocation and exercise the shared engine." />
              )}
            </div>
          </Card>
        </div>
      </div>

      <Modal open={reviewApp != null} onClose={() => setReviewApp(null)} title="Sealed review" subtitle="Score is recorded to the evidence trail; applicant identity data is never published">
        <div className="stack-3">
          <Field label="Score (0–10)"><input className="input num" type="number" min={0} max={10} step={0.1} value={score} onChange={(e) => setScore(Number(e.target.value))} /></Field>
          <button className="btn primary" onClick={() => { if (reviewApp) actions.reviewApplication(program.id, reviewApp, score); setReviewApp(null); }}>
            Record review
          </button>
        </div>
      </Modal>

      {/* Program wizard */}
      <Modal open={progOpen} onClose={() => setProgOpen(false)} title="Create grant program" subtitle="Envelope is encrypted; milestone template applies to every approved application">
        <div className="stack-3">
          <Field label="Program name"><input className="input" value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Zero-knowledge tooling bounties" /></Field>
          <Field label="Description"><input className="input" value={pDesc} onChange={(e) => setPDesc(e.target.value)} placeholder="Fund privacy-preserving infrastructure" /></Field>
          <div className="grid grid2b">
            <Field label="Envelope (USD reference)"><input className="input num" type="number" value={pTotal} onChange={(e) => setPTotal(Number(e.target.value))} /></Field>
            <Field label="Eligibility tags" hint="Comma-separated; verified during review."><input className="input" value={pElig} onChange={(e) => setPElig(e.target.value)} /></Field>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <span className="tag">3 · milestone template</span><span className="tag">30/40/30 split</span><span className="tag">sealed review</span><span className="tag mono">FHE.le(sum(allocations), envelope)</span>
          </div>
          <button className="btn primary" disabled={!pName || pTotal <= 0} onClick={() => { actions.createProgram({ name: pName, description: pDesc || "Confidential grant program", totalUsd: pTotal, eligibility: pElig.split(",").map((s) => s.trim()).filter(Boolean) }); setProgOpen(false); setPName(""); setPDesc(""); }}>
            Create program
          </button>
        </div>
      </Modal>

      {/* Application intake */}
      <Modal open={intakeOpen} onClose={() => setIntakeOpen(false)} title={`Record application — ${program.name}`} subtitle="Enters the pipeline at SUBMITTED with the 3-milestone template attached">
        <div className="stack-3">
          <div className="grid grid2b">
            <Field label="Applicant"><input className="input" value={iApplicant} onChange={(e) => setIApplicant(e.target.value)} placeholder="Protocol Guild" /></Field>
            <Field label="Requested (USD reference)"><input className="input num" type="number" value={iAsk} onChange={(e) => setIAsk(Number(e.target.value))} /></Field>
          </div>
          <Field label="Proposal title"><input className="input" value={iTitle} onChange={(e) => setITitle(e.target.value)} placeholder="Confidential payroll reference implementation" /></Field>
          <Field label="Summary"><textarea className="textarea" rows={3} value={iSummary} onChange={(e) => setISummary(e.target.value)} placeholder="What will be built, in two sentences." /></Field>
          <button className="btn primary" disabled={!iApplicant || !iTitle || iAsk <= 0} onClick={() => { actions.submitApplication(program.id, { applicant: iApplicant, title: iTitle, summary: iSummary || "—", requestedUsd: iAsk }); setIntakeOpen(false); setIApplicant(""); setITitle(""); setISummary(""); }}>
            Submit to sealed pipeline
          </button>
        </div>
      </Modal>
    </div>
  );
}
