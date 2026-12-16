"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtDate, fmtDateTime, shortAddr, cn } from "@/lib/format";
import { Badge, Card, Field, Modal, PageHead, Switch } from "@/components/ui";
import { ALL_ROLES } from "@/lib/types";
import { ROLE_PERMISSIONS } from "@/lib/data";
import { IconOrganization, IconPlus, IconShield, IconAlert, IconRefresh, IconLock, IconUsers } from "@/components/Icons";

export default function OrganizationPage() {
  const ws = useWorkspace();
  const { state, actions } = ws;
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inv, setInv] = useState({ name: "", email: "", role: "Approver" as (typeof ALL_ROLES)[number] });
  const [confirmPause, setConfirmPause] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="page">
      <PageHead
        title="Organization"
        sub="Workspaces, membership, granular roles, security controls and tenant isolation."
        badge={<Badge variant="verified">{state.org.status}</Badge>}
        actions={<button className="btn primary sm" onClick={() => setInviteOpen(true)}><IconPlus size={14} /> Invite member</button>}
      />

      <div className="grid grid-aside">
        <div className="stack-4">
          <Card title="Members" subtitle="Blockchain ownership (wallet) and application-level permissions are deliberately separate concepts">
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead><tr><th>Member</th><th>Role</th><th>Wallet</th><th>Joined</th><th>Status</th><th className="right">Manage</th></tr></thead>
                <tbody>
                  {state.members.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{m.name}</div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{m.email}</div>
                      </td>
                      <td>
                        <select
                          className="select"
                          style={{ width: 220, padding: "5px 26px 5px 9px", fontSize: 12 }}
                          value={m.role}
                          onChange={(e) => actions.setMemberRole(m.id, e.target.value as (typeof ALL_ROLES)[number])}
                          aria-label={`Role for ${m.name}`}
                        >
                          {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </td>
                      <td className="mono" style={{ fontSize: 11, color: "var(--text-faint)" }}>{shortAddr(m.wallet)}</td>
                      <td className="num" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{fmtDate(m.joinedAt)}</td>
                      <td><Badge variant={m.status === "active" ? "verified" : m.status === "invited" ? "info" : "critical"}>{m.status}</Badge></td>
                      <td className="right">
                        {m.role === "Organization owner" ? (
                          <Badge variant="default">protected</Badge>
                        ) : m.status === "suspended" ? (
                          <button className="btn sm ghost" onClick={() => actions.setMemberStatus(m.id, "active")}>Reinstate</button>
                        ) : (
                          <button className="btn sm danger" onClick={() => actions.setMemberStatus(m.id, "suspended")}>Suspend</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row mt-3" style={{ gap: 8 }}>
              <IconUsers size={14} style={{ color: "var(--text-faint)" }} />
              <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                Suspending an approver re-evaluates outstanding approvals; revocation of access is prospective and recorded.
              </span>
            </div>
          </Card>

          <Card title="Role & permission matrix" subtitle="Nine distinct roles — more than an ordinary admin flag">
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Role</th>
                    {["org.admin", "treasury", "payroll", "approvals.decide", "disclosure", "audit.read", "emergency"].map((h) => <th key={h} style={{ fontSize: 9.5 }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {ROLE_PERMISSIONS.map((rp) => {
                    const has = (prefixes: string[]) => prefixes.some((p) => rp.permissions.some((x) => x.startsWith(p)));
                    const cells: [string, boolean][] = [
                      ["org.admin", rp.permissions.includes("org.admin")],
                      ["treasury", has(["treasury"])],
                      ["payroll", has(["payroll"])],
                      ["approvals.decide", rp.permissions.includes("approvals.decide")],
                      ["disclosure", has(["disclosure"])],
                      ["audit.read", rp.permissions.includes("audit.read")],
                      ["emergency", rp.permissions.includes("emergency.pause")],
                    ];
                    return (
                      <tr key={rp.role}>
                        <td style={{ fontWeight: 600, fontSize: 12 }}>{rp.role}</td>
                        {cells.map(([label, v], i) => (
                          <td key={i} style={{ textAlign: "center" }}>
                            <span style={{ color: v ? "var(--verified)" : "var(--text-faint)", fontSize: 13 }}>{v ? "●" : "○"}</span>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Tenant isolation" subtitle="Enforced at multiple layers by design">
            <div className="stack-2" style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
              <div>· Organization id is a mandatory scope on every query at the service layer — cross-tenant access attempts are denied and logged.</div>
              <div>· Confidential values carry explicit storage classification (ciphertext / plaintext / public metadata / derived outputs) that never mix without dedicated schemas and access controls.</div>
              <div>· Application RBAC never substitutes for cryptographic access control: decryption authorization is enforced by the fhEVM permission model (production).</div>
            </div>
          </Card>
        </div>

        <div className="stack-4">
          <Card title="Organization profile">
            <div className="kv" style={{ gridTemplateColumns: "120px 1fr", fontSize: 12 }}>
              <div className="k">Name</div><div className="v" style={{ fontWeight: 700 }}>{state.org.name}</div>
              <div className="k">Legal name</div><div className="v">{state.org.legalName}</div>
              <div className="k">Type</div><div className="v">{state.org.type}</div>
              <div className="k">Parent</div><div className="v">{state.org.parent}</div>
              <div className="k">Network</div><div className="v">{state.org.network} <Badge variant="sim">97</Badge></div>
              <div className="k">Created</div><div className="v">{fmtDate(state.org.createdAt)}</div>
            </div>
          </Card>

          <Card title="Security settings">
            <div className="stack-3">
              <Field label="Session timeout">
                <select className="select" value={state.org.sessionTimeoutMin} onChange={(e) => actions.updateOrg({ sessionTimeoutMin: Number(e.target.value) })}>
                  {[15, 30, 60].map((v) => <option key={v} value={v}>{v} minutes</option>)}
                </select>
              </Field>
              <Switch on={state.org.mfaEnabled} onChange={(v) => actions.updateOrg({ mfaEnabled: v })} label="Require MFA for sensitive roles" />
              <div className="row" style={{ gap: 8, alignItems: "flex-start", border: "1px solid var(--border)", borderRadius: "var(--r-md)", padding: "10px 12px" }}>
                <IconLock size={15} style={{ color: "var(--iris)", flex: "none", marginTop: 2 }} />
                <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                  High-risk administrative operations (ownership transfer, pause) require multisignature or equivalent controls in production.
                </span>
              </div>
            </div>
          </Card>

          <Card title="Emergency controls" subtitle="Pausable by design — blocked operations state the reason">
            {state.emergencyPaused ? (
              <button className="btn verified" style={{ width: "100%" }} onClick={actions.toggleEmergencyPause}>
                <IconShield size={14} /> Lift emergency pause
              </button>
            ) : (
              <button className="btn danger" style={{ width: "100%" }} onClick={() => setConfirmPause(true)}>
                <IconAlert size={14} /> Engage emergency pause
              </button>
            )}
            <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 8 }}>
              Pausing blocks every financial workflow (payroll, treasury, grants, agents, procurement) until review completes.
            </div>
          </Card>

          <Card title="Danger zone">
            <button className="btn ghost" style={{ width: "100%" }} onClick={() => setConfirmReset(true)}>
              <IconRefresh size={14} /> Reset demo workspace
            </button>
            <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 8 }}>
              Restores the seeded December 2026 scenario and clears locally persisted state.
            </div>
          </Card>
        </div>
      </div>

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite member" subtitle="Invited members receive scoped permissions only after acceptance">
        <div className="stack-3">
          <div className="grid grid2b">
            <Field label="Name"><input className="input" value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} /></Field>
            <Field label="Email"><input className="input" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
          </div>
          <Field label="Role" hint="Each role maps to an explicit permission set — see the matrix.">
            <select className="select" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value as (typeof ALL_ROLES)[number] })}>
              {ALL_ROLES.filter((r) => r !== "Organization owner").map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <button className="btn primary" disabled={!inv.name || !inv.email} onClick={() => { actions.inviteMember(inv); setInv({ name: "", email: "", role: "Approver" }); setInviteOpen(false); }}>
            Send invitation
          </button>
        </div>
      </Modal>

      <Modal open={confirmPause} onClose={() => setConfirmPause(false)} title="Engage emergency pause?" subtitle="All financial operations block immediately">
        <div className="row mt-2" style={{ gap: 8, justifyContent: "flex-end" }}>
          <button className="btn ghost sm" onClick={() => setConfirmPause(false)}>Cancel</button>
          <button className="btn danger sm" onClick={() => { actions.toggleEmergencyPause(); setConfirmPause(false); }}>Engage pause</button>
        </div>
      </Modal>

      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset demo workspace?" subtitle="Local state is cleared and the seeded scenario restored">
        <div className="row mt-2" style={{ gap: 8, justifyContent: "flex-end" }}>
          <button className="btn ghost sm" onClick={() => setConfirmReset(false)}>Cancel</button>
          <button className="btn danger sm" onClick={() => { actions.resetWorkspace(); setConfirmReset(false); }}>Reset</button>
        </div>
      </Modal>

    </div>
  );
}
