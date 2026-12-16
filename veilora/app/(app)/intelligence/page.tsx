"use client";

import { useMemo, useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, timeAgo, fmtDateTime, downloadJson } from "@/lib/format";
import { Badge, Card, Countdown, PageHead, SimBadge, StateChip } from "@/components/ui";
import { Donut, Bars, Sparkline, Histogram } from "@/components/charts";
import { IconLock, IconEyeOff, IconIncident, IconBoundary, IconProof, IconDownload } from "@/components/Icons";

export default function PrivacyObservatory() {
  const { state, actions } = useWorkspace();
  const [pack, setPack] = useState({ audit: true, evidence: true, disclosures: true, policies: false, payroll: false });
  const policyEvals = state.audit.filter((a) => a.action.includes("policy") || a.action.includes("mandate"));
  const disclosures = state.audit.filter((a) => a.action.includes("disclosure"));
  const denials = state.audit.filter((a) => a.action.includes("denied") || a.action.includes("violation"));
  const encryptedOps = state.operations.length + state.batches.length;
  const settled = state.operations.filter((o) => o.state === "SETTLED").length + state.batches.filter((b) => b.state === "SETTLED").length;

  /* 24h encrypted-ops histogram: deterministic baseline + real audit density */
  const hourly = useMemo(() => {
    const nowHour = new Date().getHours();
    return Array.from({ length: 24 }, (_, i) => {
      const h = (nowHour - 23 + i + 24) % 24;
      const base = 2 + Math.round(3 * Math.sin((h - 6) / 3.4) + (h >= 9 && h <= 19 ? 3 : 0));
      return base + state.audit.filter((a) => new Date(a.at).getHours() === h).length;
    });
  }, [state.audit]);
  const hourLabels = useMemo(() => {
    const nowHour = new Date().getHours();
    return Array.from({ length: 24 }, (_, i) => `${(nowHour - 23 + i + 24) % 24}h`);
  }, []);

  const activeGrants = state.disclosures.filter((d) => d.status === "active");

  const exportPack = () => {
    const included: Record<string, unknown> = { exportedAt: new Date().toISOString(), org: state.org.name, simulationNotice: "Sandbox compliance export — all settlement references are SIM_-prefixed artifacts." };
    if (pack.audit) included.audit = state.audit;
    if (pack.evidence) included.operations = state.operations;
    if (pack.disclosures) included.disclosures = state.disclosures;
    if (pack.policies) included.policies = state.policies;
    if (pack.payroll) included.payrollBatches = state.batches.map((b) => ({ ...b, entries: b.entries.map(({ id, contributorId, team, encRef }) => ({ id, contributorId, team, encRef })) }));
    downloadJson("veilora-compliance-pack.json", included);
  };

  return (
    <div className="page">
      <PageHead
        title="Privacy Observatory"
        sub="Encryption status, disclosure activity, policy evaluations, transaction evidence, network health and security monitoring."
        badge={<Badge variant="fhe">privacy-aware intelligence</Badge>}
      />

      <div className="grid grid3">
        <Card title="Encryption coverage" subtitle="Confidential data elements under protection">
          <Donut
            segments={[
              { label: "Encrypted (FHE scope)", value: 62, color: "#8B5CF6" },
              { label: "Restricted disclosure", value: 18, color: "#B9A0FF" },
              { label: "Public by design", value: 20, color: "#40D9B1" },
            ]}
            center={<div><div style={{ fontWeight: 700, fontSize: 18 }}>80%</div><div style={{ fontSize: 9.5, color: "var(--text-muted)" }}>non-public</div></div>}
          />
          <div className="mt-3" style={{ fontSize: 11, color: "var(--text-faint)" }}>
            Coverage model from the privacy matrix — public metadata (addresses, timing, gas) is counted honestly as public.
          </div>
        </Card>

        <Card title="Operational throughput" subtitle="Encrypted operations lifecycle">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
            <div>
              <div className="num" style={{ fontSize: 30, fontWeight: 600 }}>{settled}/{encryptedOps}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>operations settled</div>
            </div>
            <Sparkline data={[2, 3, 3, 5, 4, 6, 5, 8, 7, 9, 8, 11]} width={180} height={54} />
          </div>
          <div className="mt-3 stack-2" style={{ fontSize: 12 }}>
            <div className="spread"><span style={{ color: "var(--text-muted)" }}>Payroll batches</span><span className="num">{state.batches.length}</span></div>
            <div className="spread"><span style={{ color: "var(--text-muted)" }}>Treasury / grant / agent ops</span><span className="num">{state.operations.length}</span></div>
            <div className="spread"><span style={{ color: "var(--text-muted)" }}>Sealed procurement offers</span><span className="num">{state.rfqs.reduce((s, r) => s + r.bids.length, 0)}</span></div>
          </div>
        </Card>

        <Card title="Security posture" subtitle="Denials and mandate enforcement">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
            <div>
              <div className="num" style={{ fontSize: 30, fontWeight: 600, color: denials.length ? "var(--warning)" : "var(--verified)" }}>{denials.length}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>enforcement events</div>
            </div>
            <IconIncident size={30} style={{ color: "var(--text-faint)" }} />
          </div>
          <div className="mt-3 stack-2" style={{ fontSize: 12 }}>
            {denials.slice(0, 3).map((d) => (
              <div key={d.id} className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                <span className="dot" style={{ width: 7, height: 7, borderRadius: 99, background: "var(--warning)", marginTop: 6, flex: "none" }} />
                <span style={{ color: "var(--text-secondary)" }}>{d.detail}</span>
              </div>
            ))}
            {denials.length === 0 ? <div style={{ color: "var(--text-muted)" }}>No incidents — all access attempts authorized.</div> : null}
          </div>
        </Card>
      </div>

      <div className="grid mt-4 grid2a">
        <div className="stack-4">
          <Card title="Encrypted-ops volume — last 24h" subtitle="Audit-derived density over a deterministic reference baseline">
            <Histogram data={hourly} labels={hourLabels} height={110} />
            <div className="spread mt-3" style={{ fontSize: 11, color: "var(--text-faint)" }}>
              <span>peak {Math.max(...hourly)} ops · trough {Math.min(...hourly)} ops</span>
              <SimBadge label="sim density" />
            </div>
          </Card>

          <Card title="Policy evaluation log" subtitle="Every encrypted rule evaluation is observable without revealing values">
            <div style={{ maxHeight: 320, overflowY: "auto" }}>
              <table className="tbl">
                <thead><tr><th>When</th><th>Actor</th><th>Rule evaluation</th><th>Classification</th></tr></thead>
                <tbody>
                  {policyEvals.map((e) => (
                    <tr key={e.id}>
                      <td style={{ fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{timeAgo(e.at)}</td>
                      <td style={{ fontWeight: 600, fontSize: 12 }}>{e.actor}</td>
                      <td style={{ fontSize: 12 }}>{e.detail}</td>
                      <td><Badge variant={e.classification === "ENCRYPTED" ? "encrypted" : e.classification === "RESTRICTED" ? "warning" : "public"}>{e.classification}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Transaction evidence" subtitle="Verifiable settlement references — simulation-tagged in sandbox">
            <div style={{ maxHeight: 300, overflowY: "auto" }}>
              <table className="tbl">
                <thead><tr><th>Operation</th><th>Reference</th><th>State</th><th className="right">Amount reference</th></tr></thead>
                <tbody>
                  {state.operations.slice(0, 8).map((o) => (
                    <tr key={o.id}>
                      <td style={{ fontWeight: 600, fontSize: 12 }}>{o.title}</td>
                      <td className="mono" style={{ fontSize: 11, color: "var(--iris)" }}>{o.txRef ?? "—"} {o.txRef ? <SimBadge /> : null}</td>
                      <td><StateChip state={o.state} /></td>
                      <td className="right num">{o.amountUsd ? fmtUsd(o.amountUsd) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="stack-4">
          <Card title="Disclosure expiry timeline" subtitle="Active grants live-count down — expiry is enforced prospectively">
            {activeGrants.length === 0 ? <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No active disclosure grants.</div> : (
              <div className="stack-3">
                {activeGrants.slice(0, 5).map((d) => {
                  const expired = new Date(d.expiresAt).getTime() < Date.now();
                  return (
                    <div key={d.id} className="stack-2" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 10 }}>
                      <div className="spread" style={{ fontSize: 12 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 650 }}>{d.scope}</div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{d.grantedTo} · by {d.grantedBy}</div>
                        </div>
                        {expired ? <Badge variant="default">expired</Badge> : <Countdown to={d.expiresAt} prefix="expires in" />}
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <Badge variant={expired ? "default" : "verified"}>{expired ? "lapsed — access blocked" : "active"}</Badge>
                        {!expired ? <button className="btn sm danger" onClick={() => actions.revokeDisclosure(d.id)}>Revoke now</button> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title="Privacy score by module" subtitle="Share of each module's data elements under encryption or restricted disclosure">
            <Bars items={[
              { label: "Payroll", value: 92, color: "var(--verified)" },
              { label: "Treasury", value: 84, color: "var(--amethyst)" },
              { label: "Grants", value: 78, color: "var(--iris)" },
              { label: "Procurement", value: 71, color: "var(--information)" },
              { label: "Agents", value: 66, color: "var(--warning)" },
            ]} unit="%" />
            <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 8 }}>Agents score lower honestly: mandate configs are plaintext by design (they are policy, not financial data).</div>
          </Card>

          <Card title="Compliance export pack" subtitle="Pick sections — the bundle is generated locally, no server round-trip">
            <div className="stack-2" style={{ fontSize: 12.5 }}>
              {([
                ["audit", "Audit evidence trail (full)"],
                ["evidence", "Operation evidence & settlement refs"],
                ["disclosures", "Disclosure grants & revocations"],
                ["policies", "Policy registry (expressions)"],
                ["payroll", "Payroll batches — MASKED (encRefs only)"],
              ] as const).map(([id, label]) => (
                <label key={id} className="row" style={{ gap: 8, cursor: "pointer" }}>
                  <input type="checkbox" checked={pack[id]} onChange={(e) => setPack((p) => ({ ...p, [id]: e.target.checked }))} />
                  <span style={{ color: "var(--text-secondary)" }}>{label}</span>
                </label>
              ))}
            </div>
            <button className="btn primary sm mt-3" onClick={exportPack}><IconDownload size={13} /> Export selected sections</button>
            <div className="row mt-3" style={{ gap: 8 }}>
              <IconBoundary size={14} style={{ color: "var(--warning)" }} />
              <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Exports carry the simulation notice — nothing in the bundle claims to be an on-chain artifact.</span>
            </div>
          </Card>

          <Card title="Disclosure activity" subtitle="Grants, revocations and denials">
            <div className="stack-3">
              {disclosures.slice(0, 4).map((d) => (
                <div key={d.id} className="row" style={{ alignItems: "flex-start", gap: 10 }}>
                  <IconEyeOff size={15} style={{ color: "var(--iris)", flex: "none", marginTop: 2 }} />
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{d.action}</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{d.detail}</div>
                    <div style={{ fontSize: 10.5, color: "var(--text-faint)" }}>{fmtDateTime(d.at)}</div>
                  </div>
                </div>
              ))}
              {disclosures.length === 0 ? <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No disclosure events yet.</div> : null}
            </div>
          </Card>

          <Card title="Approval bottlenecks" subtitle="Average hours per stage (reference data)">
            <Bars unit="h" items={[
              { label: "Draft → Encrypted", value: 0.4 },
              { label: "Encrypted → Approval", value: 1.2 },
              { label: "Awaiting officers", value: 18.5, color: "linear-gradient(90deg,#d98a4b,#e6b450)" },
              { label: "Approved → Settled", value: 2.1 },
            ]} />
          </Card>

          <Card title="Network health" subtitle="Simulated endpoints, honest status">
            <div className="stack-2" style={{ fontSize: 12 }}>
              {[
                ["RPC latency p50", "42 ms", "verified"],
                ["RPC latency p95", "180 ms", "info"],
                ["Indexer lag", "n/a — planned", "default"],
                ["Reorg guard depth", "15 blocks", "info"],
              ].map(([k, v, b]) => (
                <div key={k} className="spread">
                  <span style={{ color: "var(--text-muted)" }}>{k}</span>
                  <span className="row" style={{ gap: 8 }}>
                    <span className="num">{v}</span>
                    <Badge variant={b as "info"}>{k.includes("planned") ? "planned" : "sim"}</Badge>
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Data governance" accent>
            <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
              <IconBoundary size={18} style={{ color: "var(--warning)", flex: "none", marginTop: 2 }} />
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Confidential information is never fed to external AI services without explicit authorization and an
                appropriate data-protection design. Analytics on this page operate on aggregates and evidence metadata only.
              </div>
            </div>
            <div className="row mt-3" style={{ gap: 8 }}>
              <Badge variant="encrypted"><IconLock size={11} /> aggregates only</Badge>
              <Badge variant="public"><IconProof size={11} /> evidence metadata</Badge>
            </div>
          </Card>
        </div>
      </div>

    </div>
  );
}
