"use client";

import { Fragment, useMemo, useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtDateTime, downloadJson, cn } from "@/lib/format";
import { Badge, Card, Chips, PageHead, SimBadge } from "@/components/ui";
import { IconActivity, IconDownload, IconSearch, IconProof } from "@/components/Icons";

const RANGES: Record<string, number> = { "1h": 1, "24h": 24, "7d": 24 * 7, "all": Number.MAX_SAFE_INTEGER };

export default function ActivityPage() {
  const { state } = useWorkspace();
  const [module, setModule] = useState("all");
  const [cls, setCls] = useState("all");
  const [q, setQ] = useState("");
  const [range, setRange] = useState("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  const modules = useMemo(() => Array.from(new Set(state.audit.map((a) => a.module))), [state.audit]);
  const events = state.audit.filter((a) =>
    (module === "all" || a.module === module) &&
    (cls === "all" || a.classification === cls) &&
    (Date.now() - new Date(a.at).getTime() < RANGES[range] * 3600e3) &&
    (!q || (a.action + a.detail + a.actor).toLowerCase().includes(q.toLowerCase()))
  );

  return (
    <div className="page">
      <PageHead
        title="Activity & Evidence"
        sub="Unified audit trail — every confidential operation, approval, disclosure and denial is recorded with its classification."
        badge={<Badge variant="verified">append-only evidence</Badge>}
        actions={
          <button className="btn ghost sm" onClick={() => downloadJson(`veilora-audit-${new Date().toISOString().slice(0, 10)}.json`, events)}>
            <IconDownload size={14} /> Export JSON
          </button>
        }
      />

      <Card>
        <div className="row-wrap" style={{ gap: 10, marginBottom: 14 }}>
          <div className="row" style={{ gap: 8, flex: 1, minWidth: 220 }}>
            <IconSearch size={14} style={{ color: "var(--text-faint)" }} />
            <input className="input" placeholder="Filter by action, actor or detail…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="select" style={{ width: 180 }} value={module} onChange={(e) => setModule(e.target.value)}>
            <option value="all">All modules</option>
            {modules.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select className="select" style={{ width: 180 }} value={cls} onChange={(e) => setCls(e.target.value)}>
            <option value="all">All classifications</option>
            <option value="PUBLIC">PUBLIC</option>
            <option value="ENCRYPTED">ENCRYPTED</option>
            <option value="RESTRICTED">RESTRICTED</option>
          </select>
          <Badge variant="default">{events.length} events</Badge>
        </div>

        <div className="row-wrap" style={{ gap: 10, marginBottom: 12 }}>
          <Chips options={["1h", "24h", "7d", "all"]} value={range} onChange={setRange} allLabel="All time" />
        </div>

        <div style={{ maxHeight: 640, overflowY: "auto" }}>
          <table className="tbl cardify">
            <thead><tr><th>Time</th><th>Module</th><th>Actor</th><th>Action</th><th>Detail</th><th>Class</th><th /></tr></thead>
            <tbody>
              {events.map((e) => (
                <Fragment key={e.id}>
                  <tr onClick={() => setExpanded(expanded === e.id ? null : e.id)} style={{ cursor: "pointer" }}>
                    <td data-label="Time" className="num" style={{ fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{fmtDateTime(e.at)}</td>
                    <td data-label="Module"><Badge variant="public">{e.module}</Badge></td>
                    <td data-label="Actor" style={{ fontWeight: 600, fontSize: 12 }}>{e.actor}</td>
                    <td data-label="Action" className="mono" style={{ fontSize: 11.5, color: "var(--iris)" }}>{e.action}</td>
                    <td data-label="Detail" style={{ fontSize: 12, color: "var(--text-secondary)", maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.detail}</td>
                    <td data-label="Class">
                      <Badge variant={e.classification === "ENCRYPTED" ? "encrypted" : e.classification === "RESTRICTED" ? "warning" : "public"}>{e.classification}</Badge>
                    </td>
                    <td data-label="Ref" className="right">{e.ref ? <span className="mono" style={{ fontSize: 10.5, color: "var(--text-faint)" }}>{e.ref.slice(0, 12)}…</span> : null}</td>
                  </tr>
                  {expanded === e.id ? (
                    <tr>
                      <td colSpan={7} style={{ background: "rgba(139,92,246,0.05)" }}>
                        <div className="stack-2" style={{ padding: "6px 4px", fontSize: 12 }}>
                          <div className="row-wrap" style={{ gap: 10 }}>
                            <span className="tag">event id: <span className="mono" style={{ fontSize: 11 }}>{e.id}</span></span>
                            {e.ref ? <span className="tag">reference: <span className="mono" style={{ fontSize: 11 }}>{e.ref}</span></span> : null}
                            <span className="tag">retention: 365 days (configurable)</span>
                          </div>
                          <div style={{ color: "var(--text-secondary)" }}>{e.detail}</div>
                          <div className="row" style={{ gap: 8 }}>
                            <IconProof size={13} style={{ color: "var(--verified)" }} />
                            <span style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
                              Evidence layers: actor identity (session), operation reference, policy version context. Encrypted values are never included in plaintext evidence.
                            </span>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
          {events.length === 0 ? (
            <div className="empty" style={{ marginTop: 10 }}>
              <IconActivity size={22} />
              <div>No events match the current filters.</div>
            </div>
          ) : null}
        </div>
      </Card>

      <div className="row mt-3" style={{ gap: 8 }}>
        <SimBadge />
        <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
          Audit events generated in this sandbox are stored client-side and exportable. Production deployments persist append-only evidence to PostgreSQL with signed event indexing and retention policy enforcement.
        </span>
      </div>
    </div>
  );
}
