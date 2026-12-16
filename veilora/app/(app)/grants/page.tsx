"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDate } from "@/lib/format";
import { Badge, Card, Empty, Field, Modal, PageHead, Progress, SimBadge } from "@/components/ui";
import { IconGrants, IconLock, IconProof, IconCheck, IconX, IconEyeOff } from "@/components/Icons";

export default function GrantsPage() {
  const { state, actions } = useWorkspace();
  const program = state.programs[0];
  const [reviewApp, setReviewApp] = useState<string | null>(null);
  const [score, setScore] = useState(7);
  const allocated = program.applications.filter((a) => a.status === "approved").reduce((s, a) => s + (a.allocatedUsd ?? 0), 0);
  const disbursed = program.applications.flatMap((a) => a.milestones).filter((m) => m.status === "disbursed").reduce((s, m) => s + m.amountUsd, 0);

  return (
    <div className="page">
      <PageHead
        title="Veil Grants"
        sub="Private applications, encrypted allocations, milestone-based disbursement and selective verification."
        badge={<Badge variant="encrypted"><IconLock size={11} /> allocations encrypted</Badge>}
      />

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <div className="card kpi"><div className="kpi-label">Program</div><div style={{ fontWeight: 700, fontSize: 16 }}>{program.name}</div><div className="kpi-delta">{program.applications.length} applications · created {fmtDate(program.createdAt)}</div></div>
        <div className="card kpi"><div className="kpi-label">Program size</div><div className="kpi-value">{fmtUsd(program.totalUsd, { compact: true })}</div><div className="kpi-delta">encrypted program envelope</div></div>
        <div className="card kpi"><div className="kpi-label">Allocated</div><div className="kpi-value">{fmtUsd(allocated, { compact: true })}</div><div className="progress mt-2"><i style={{ width: `${(allocated / program.totalUsd) * 100}%` }} /></div></div>
        <div className="card kpi"><div className="kpi-label">Disbursed</div><div className="kpi-value">{fmtUsd(disbursed, { compact: true })}</div><div className="kpi-delta">milestone-gated, policy grant-v1.4</div></div>
      </div>

      <div className="grid mt-4 grid-aside">
        <div className="stack-4">
          <Card title="Applications" subtitle="Sealed review workflow — scores are organizational records, beneficiary financials stay private">
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead>
                  <tr><th>Applicant</th><th>Proposal</th><th className="right">Requested</th><th>Status</th><th>Score</th><th className="right">Actions</th></tr>
                </thead>
                <tbody>
                  {program.applications.map((a) => (
                    <tr key={a.id}>
                      <td style={{ fontWeight: 600 }}>{a.applicant}</td>
                      <td style={{ maxWidth: 260 }}>
                        {a.title}
                        <div style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.summary}</div>
                      </td>
                      <td className="right num">{fmtUsd(a.requestedUsd, { compact: true })}</td>
                      <td>
                        <Badge variant={a.status === "approved" ? "verified" : a.status === "rejected" ? "critical" : a.status === "review" ? "info" : "default"}>{a.status}</Badge>
                      </td>
                      <td className="num">{a.score != null ? `${a.score.toFixed(1)}/10` : "—"}</td>
                      <td className="right">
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
          </Card>

          {program.applications.filter((a) => a.status === "approved").map((a) => (
            <Card
              key={a.id}
              title={`Milestones — ${a.applicant}`}
              subtitle={`Encrypted allocation ${a.allocationEncRef} · ${fmtUsd(a.allocatedUsd ?? 0)} reference`}
              actions={a.milestones[0]?.status === "disbursed" ? <SimBadge /> : undefined}
            >
              <div className="stack-3">
                {a.milestones.map((m) => (
                  <div key={m.id} className="row" style={{ gap: 12, borderBottom: "1px solid var(--border)", paddingBottom: 12 }}>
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
                    <button
                      className="btn sm primary"
                      disabled={m.status !== "ready"}
                      onClick={() => actions.disburseMilestone(program.id, a.id, m.id)}
                    >
                      Disburse
                    </button>
                  </div>
                ))}
                <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
                  Gating: FHE.ge(milestoneProgress, 1) → allowDisburse — locked milestones are blocked by the policy engine, not by the UI.
                </div>
              </div>
            </Card>
          ))}
        </div>

        <div className="stack-4">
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
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Programs</span><span className="num">1</span></div>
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

    </div>
  );
}
