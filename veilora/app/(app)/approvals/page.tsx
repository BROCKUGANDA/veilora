"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtDateTime, cn, hoursUntil } from "@/lib/format";
import { Badge, Card, Empty, PageHead, Tabs, Field } from "@/components/ui";
import { IconApprovals, IconCheck, IconX, IconClock, IconAlert } from "@/components/Icons";

const MODULE_COLOR: Record<string, "encrypted" | "info" | "warning" | "fhe"> = {
  payroll: "fhe", treasury: "info", grants: "encrypted", agents: "warning", procurement: "encrypted",
};

export default function ApprovalsPage() {
  const { state, actions, currentUser } = useWorkspace();
  const [tab, setTab] = useState("pending");
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const pending = state.approvals.filter((a) => a.status === "pending");
  const decided = state.approvals.filter((a) => a.status !== "pending");

  return (
    <div className="page">
      <PageHead
        title="Approvals"
        sub="Multi-party authorization with thresholds, expiry and duplicate prevention. Removing an approver re-evaluates outstanding requests."
        badge={<Badge variant={pending.length ? "warning" : "verified"} pulse={pending.length > 0}>{pending.length} pending</Badge>}
      />

      <Tabs active={tab} onChange={setTab} tabs={[
        { id: "pending", label: "Pending queue", count: pending.length },
        { id: "decided", label: "Decision record", count: decided.length },
      ]} />

      <div className="stack-4 mt-4">
        {tab === "pending" && (pending.length === 0 ? (
          <Empty icon={<IconApprovals size={22} />} title="Queue is clear" body="No operations await authorization. Thresholds remain armed." />
        ) : pending.map((a) => {
          const h = hoursUntil(a.expiresAt);
          const expiring = h < 24;
          const decidedByMe = a.decisions.some((d) => d.memberId === currentUser.id);
          return (
            <Card key={a.id} hoverable accent>
              <div className="spread" style={{ alignItems: "flex-start" }}>
                <div style={{ minWidth: 0 }}>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <Badge variant={MODULE_COLOR[a.module] ?? "public"}>{a.module}</Badge>
                    <span style={{ fontWeight: 700, fontSize: 13.5 }}>{a.title}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>{a.context}</div>
                  <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 4 }}>
                    Requested by {a.requestedBy} · {fmtDateTime(a.createdAt)} · operation <span className="mono">{a.opId}</span>
                  </div>
                </div>
                <div className="row" style={{ gap: 8, flex: "none" }}>
                  <Badge variant={expiring ? "critical" : "default"}><IconClock size={11} /> {expiring ? `${Math.max(0, Math.round(h))}h left` : `${Math.round(h)}h left`}</Badge>
                </div>
              </div>

              <div className="row-wrap mt-3" style={{ gap: 8 }}>
                {["Sofia Alvarez", "Jonas Weber"].map((name) => {
                  const d = a.decisions.find((x) => x.name === name);
                  return (
                    <span key={name} className={cn("tag")} style={{ borderColor: d ? (d.decision === "approved" ? "var(--border-verified)" : "rgba(240,97,109,0.5)") : undefined }}>
                      {d ? (d.decision === "approved" ? <IconCheck size={12} style={{ color: "var(--verified)" }} /> : <IconX size={12} style={{ color: "var(--critical)" }} />) : <IconClock size={12} />}
                      {name} · {d ? d.decision : "awaiting"}
                    </span>
                  );
                })}
                <Badge variant="info">{a.decisions.filter((d) => d.decision === "approved").length}/{a.requiredCount} approvals</Badge>
              </div>

              {decidedByMe ? (
                <div className="row mt-3" style={{ gap: 8 }}>
                  <IconCheck size={14} style={{ color: "var(--verified)" }} />
                  <span style={{ fontSize: 12, color: "var(--verified)" }}>Your decision is recorded. Threshold progress continues with other officers.</span>
                </div>
              ) : (
                <div className="row mt-3" style={{ gap: 8 }}>
                  <button className="btn sm verified" onClick={() => actions.decideApproval(a.id, "approved")}>
                    <IconCheck size={13} /> Approve as {currentUser.name}
                  </button>
                  <button className="btn sm danger" onClick={() => { setRejectFor(a.id); setReason(""); }}>
                    <IconX size={13} /> Reject
                  </button>
                </div>
              )}
            </Card>
          );
        }))}

        {tab === "pending" && (
          <Card title="Authorization policy" subtitle="How the engine treats approvals">
            <div className="stack-2" style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
              <div>· Thresholds are explicit per operation (default 2-of-2 officers); duplicates by the same officer cannot double-count.</div>
              <div>· Expiry invalidates execution authorization — an expired request must be re-raised.</div>
              <div>· Removing an approver re-evaluates outstanding requests; collected approvals from the removed role stop counting.</div>
              <div>· Rejection cancels the linked operation through its state machine — nothing executes partially.</div>
            </div>
          </Card>
        )}

        {tab === "decided" && (
          <Card title="Decision record" subtitle="Immutable organizational history">
            <table className="tbl">
              <thead><tr><th>Request</th><th>Module</th><th>Outcome</th><th>Decisions</th><th className="right">Closed</th></tr></thead>
              <tbody>
                {decided.map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 600 }}>{a.title}</td>
                    <td><Badge variant={MODULE_COLOR[a.module] ?? "public"}>{a.module}</Badge></td>
                    <td><Badge variant={a.status === "approved" ? "verified" : "critical"}>{a.status}</Badge></td>
                    <td style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      {a.decisions.map((d) => `${d.name}: ${d.decision}`).join(" · ") || "expired"}
                    </td>
                    <td className="right num" style={{ fontSize: 11.5 }}>{fmtDateTime(a.decisions[a.decisions.length - 1]?.at ?? a.expiresAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      {rejectFor ? (
        <div className="overlay" onClick={() => setRejectFor(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 17 }}>Reject operation</h3>
            <p style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Rejection cancels the linked operation via its state machine and records the reason as evidence.</p>
            <Field label="Reason (recorded)">
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. insufficient documentation for milestone claim" />
            </Field>
            <div className="row mt-3" style={{ gap: 8, justifyContent: "flex-end" }}>
              <button className="btn ghost sm" onClick={() => setRejectFor(null)}>Cancel</button>
              <button className="btn danger sm" onClick={() => { actions.decideApproval(rejectFor, "rejected", reason || "Rejected without stated reason"); setRejectFor(null); }}>
                <IconAlert size={13} /> Confirm rejection
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
