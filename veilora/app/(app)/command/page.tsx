"use client";

import Link from "next/link";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, timeAgo } from "@/lib/format";
import { Badge, Card, PageHead, StateChip, Stat, SimBadge, type BadgeVariant } from "@/components/ui";
import { Sparkline, FlowGraph } from "@/components/charts";
import { IconPayroll, IconAgents, IconIncident, IconArrowRight, IconLock } from "@/components/Icons";

export default function CommandCenter() {
  const ws = useWorkspace();
  const { state } = ws;
  const pending = state.approvals.filter((a) => a.status === "pending");
  const decBatch = state.batches.find((b) => b.id === "pb_dec_2026") ?? state.batches[0];
  const novBatch = state.batches.find((b) => b.period.includes("November"));
  const activeAgents = state.agents.filter((a) => a.status === "active");
  const settledOps = state.operations.filter((o) => o.state === "SETTLED");
  const secEvents = state.audit.filter((a) => a.module === "security" || a.action.includes("denied") || a.action.includes("violation"));
  const publicTotal = state.assets.reduce((s, a) => s + a.usdReference, 0);
  const program = state.programs[0];
  const approvedApps = program.applications.filter((a) => a.status === "approved");
  const allocated = approvedApps.reduce((s, a) => s + (a.allocatedUsd ?? 0), 0);

  return (
    <div className="page">
      <PageHead
        title="Command Center"
        sub={`${state.org.name} · ${state.org.network} (simulated) · confidential operations overview`}
        badge={<Badge variant="verified" pulse>{state.org.status}</Badge>}
        actions={
          <>
            <Badge variant="sim" className="badge">sandbox data</Badge>
            <Link href="/payroll" className="btn primary sm" style={{ textDecoration: "none" }}>
              <IconPayroll size={14} /> Run payroll demo
            </Link>
          </>
        }
      />

      {/* KPI ROW */}
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        <Stat label="Treasury — public on-chain value" value={fmtUsd(publicTotal, { compact: true })} delta="On-chain balances remain public metadata">
          <div className="row mt-2" style={{ gap: 8 }}>
            <Badge variant="encrypted"><IconLock size={11} /> confidential records encrypted</Badge>
          </div>
        </Stat>
        <Stat label="Encrypted operations" value={state.operations.length + state.batches.length} delta={`${settledOps.length} settled · ${state.batches.filter((b) => ["SUBMITTED", "CONFIRMED"].includes(b.state)).length} in flight`}>
          <div className="mt-2"><Sparkline data={[3, 5, 4, 7, 6, 9, 8, 12, 11, 14]} width={200} height={34} /></div>
        </Stat>
        <Stat label="Pending approvals" value={pending.length} delta="2-of-2 officer thresholds armed">
          <Link href="/approvals" className="btn sm ghost mt-2" style={{ textDecoration: "none" }}>Review queue <IconArrowRight size={12} /></Link>
        </Stat>
        <Stat label="Active agents" value={`${activeAgents.length}/${state.agents.length}`} delta="Mandate-bound · human gates armed">
          <div className="row mt-2" style={{ gap: 8 }}>
            <Badge variant="fhe"><IconAgents size={11} /> encrypted mandate checks</Badge>
          </div>
        </Stat>
      </div>

      <div className="grid mt-4 grid2a">
        <div className="stack-4">
          {/* Confidential execution flow */}
          <Card title="Confidential Policy Execution" subtitle="The shared engine across payroll, grants, treasury and agents" accent>
            <FlowGraph compact />
          </Card>

          {/* Payroll */}
          <Card
            title="Payroll activity"
            subtitle="December 2026 cycle — 24 contributors, $80,000 encrypted budget"
            actions={<Link href="/payroll" className="btn sm ghost" style={{ textDecoration: "none" }}>Open Payroll Studio</Link>}
          >
            <div className="row-wrap" style={{ marginBottom: 12 }}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>{decBatch.period}</span>
              <StateChip state={decBatch.state} />
              <Badge variant="default">{decBatch.entries.length} entries</Badge>
              <Badge variant="default">policy {decBatch.policyVersion}</Badge>
            </div>
            {novBatch ? (
              <div className="row-wrap" style={{ marginBottom: 12, fontSize: 12.5, color: "var(--text-muted)" }}>
                <span>November cycle</span>
                <StateChip state={novBatch.state} />
                <span className="mono" style={{ fontSize: 11 }}>{novBatch.txRef}</span>
                <SimBadge />
              </div>
            ) : null}
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <span className="tag">Individual amounts: <Badge variant="encrypted">ENCRYPTED</Badge></span>
              <span className="tag">Aggregate evidence: <Badge variant="verified">SEALED</Badge></span>
            </div>
          </Card>

          {/* Grants + agents */}
          <div className="grid grid2b">
            <Card title="Grant activity" subtitle={program.name}>
              <div className="stack-3">
                <div className="spread" style={{ fontSize: 12.5 }}>
                  <span style={{ color: "var(--text-muted)" }}>Allocated (encrypted references)</span>
                  <span className="num">{fmtUsd(allocated, { compact: true })} / {fmtUsd(program.totalUsd, { compact: true })}</span>
                </div>
                <div className="progress"><i style={{ width: `${(allocated / program.totalUsd) * 100}%` }} /></div>
                <div className="spread" style={{ fontSize: 12 }}>
                  <span style={{ color: "var(--text-muted)" }}>{program.applications.length} applications · {approvedApps.length} approved</span>
                  <Link href="/grants" className="btn sm ghost" style={{ textDecoration: "none" }}>Open</Link>
                </div>
              </div>
            </Card>
            <Card title="Agent activity" subtitle="Live mandate enforcement">
              <div className="stack-3">
                {state.agents.slice(0, 2).map((a) => (
                  <div key={a.id} className="row" style={{ gap: 10 }}>
                    <IconAgents size={16} style={{ color: a.status === "active" ? "var(--verified)" : "var(--text-faint)", flex: "none" }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {a.executions[0]?.state.replace("_", " ")} · limit {fmtUsd(a.txLimitUsd, { compact: true })}/tx
                      </div>
                    </div>
                    <Badge variant={a.status === "active" ? "verified" : "default"} style={{ marginLeft: "auto" }}>{a.status}</Badge>
                  </div>
                ))}
                <Link href="/agents" className="btn sm ghost" style={{ textDecoration: "none", alignSelf: "flex-start" }}>Control room</Link>
              </div>
            </Card>
          </div>

          {/* Recent transactions */}
          <Card title="Recent transaction evidence" subtitle="Every settlement carries verifiable, non-disclosing references">
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead><tr><th>Operation</th><th>Module</th><th>Reference</th><th>State</th><th className="right">Updated</th></tr></thead>
                <tbody>
                  {state.operations.slice(0, 5).map((o) => (
                    <tr key={o.id}>
                      <td style={{ fontWeight: 600 }}>{o.title}</td>
                      <td><Badge variant="public">{o.module}</Badge></td>
                      <td className="mono" style={{ fontSize: 11.5, color: "var(--iris)" }}>{o.txRef ?? "—"}</td>
                      <td><StateChip state={o.state} /></td>
                      <td className="right" style={{ color: "var(--text-muted)", fontSize: 11.5 }}>{timeAgo(o.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="stack-4">
          {/* Treasury snapshot */}
          <Card title="Treasury snapshot" subtitle="Public balances vs confidential records" actions={<Link href="/treasury" className="btn sm ghost" style={{ textDecoration: "none" }}>Open</Link>}>
            <div className="stack-3">
              {state.assets.map((a) => (
                <div key={a.id} className="spread">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>{a.symbol}</div>
                    <div style={{ fontSize: 10.5, color: "var(--text-faint)" }}>{a.chain}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="num" style={{ fontSize: 12.5 }}>{a.publicBalance.toLocaleString()} {a.symbol}</div>
                    <div style={{ marginTop: 3 }}><Badge variant="encrypted">enc {a.encRef}</Badge></div>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Security events */}
          <Card title="Security events" subtitle="Denials, mandate bounds and incidents" actions={<Link href="/activity" className="btn sm ghost" style={{ textDecoration: "none" }}>Evidence</Link>}>
            <div className="stack-3">
              {secEvents.slice(0, 4).map((e) => (
                <div key={e.id} className="row" style={{ alignItems: "flex-start", gap: 10 }}>
                  <IconIncident size={15} style={{ color: e.action.includes("denied") || e.action.includes("violation") ? "var(--critical)" : "var(--warning)", flex: "none", marginTop: 2 }} />
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{e.action}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{e.detail}</div>
                    <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 2 }}>{timeAgo(e.at)}</div>
                  </div>
                </div>
              ))}
              {secEvents.length === 0 ? <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No security events.</div> : null}
            </div>
          </Card>

          {/* Network & integrations */}
          <Card title="Network & integrations" subtitle="Honest status of every external dependency">
            <div className="stack-3" style={{ fontSize: 12 }}>
              {[
                ["BNB Smart Chain testnet (97)", "SIMULATED", "sim" as const],
                ["Zama fhEVM confidential layer", "SIMULATED", "sim" as const],
                ["Client encryption (WebCrypto)", "ACTIVE (stand-in)", "info" as const],
                ["Approval engine (2-of-2)", "ACTIVE", "verified" as const],
                ["Event indexer (reorg-aware)", "PLANNED", "default" as const],
                ["PostgreSQL / Redis / NestJS", "SANDBOX-LOCAL", "default" as const],
              ].map(([label, status, variant]) => (
                <div key={label} className="spread">
                  <span style={{ color: "var(--text-secondary)" }}>{label}</span>
                  <Badge variant={variant as BadgeVariant}>{status}</Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

    </div>
  );
}
