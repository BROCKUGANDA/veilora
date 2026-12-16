"use client";

import { useWorkspace } from "@/lib/store";
import { fmtUsd, timeAgo, fmtDateTime } from "@/lib/format";
import { Badge, Card, PageHead, SimBadge, StateChip } from "@/components/ui";
import { Donut, Bars, Sparkline } from "@/components/charts";
import { IconLock, IconEyeOff, IconIncident, IconBoundary, IconProof } from "@/components/Icons";

export default function PrivacyObservatory() {
  const { state } = useWorkspace();
  const policyEvals = state.audit.filter((a) => a.action.includes("policy") || a.action.includes("mandate"));
  const disclosures = state.audit.filter((a) => a.action.includes("disclosure"));
  const denials = state.audit.filter((a) => a.action.includes("denied") || a.action.includes("violation"));
  const encryptedOps = state.operations.length + state.batches.length;
  const settled = state.operations.filter((o) => o.state === "SETTLED").length + state.batches.filter((b) => b.state === "SETTLED").length;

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
