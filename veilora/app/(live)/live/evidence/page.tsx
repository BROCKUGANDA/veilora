"use client";
/* Live evidence ledger: append-only server records derived from verified chain events, with filtering and indexer sync. */
import { useCallback, useEffect, useState } from "react";
import { useLive } from "@/lib/live/useLive";
import { liveApi, type LiveEvidence } from "@/lib/live/api";
import { shortHex, txUrl } from "@/lib/live/chain";
import { Badge, Card, Empty, Field, PageHead } from "@/components/ui";
import { Notice, OrgGate, TxLink } from "@/components/live/LiveBits";

const CLASS_TONE: Record<string, "warning" | "encrypted" | "public" | "info" | "default"> = {
  PUBLIC: "public", RESTRICTED: "warning", ENCRYPTED: "encrypted",
};

export default function LiveEvidencePage() {
  const l = useLive();
  const orgId = l.activeOrg?.id ?? "";
  const sessionWallet = l.session?.wallet ?? null;

  const [events, setEvents] = useState<LiveEvidence[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [filters, setFilters] = useState({ module: "all", classification: "all", q: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [exported, setExported] = useState<string | null>(null);

  const load = useCallback(async (opts: { append?: boolean; cursorOverride?: number | null; filterOverride?: typeof filters } = {}) => {
    if (!orgId || !sessionWallet) return;
    setLoading(true);
    setError(null);
    try {
      const f = opts.filterOverride ?? filters;
      const params = new URLSearchParams({ orgId, limit: "50" });
      if (f.module !== "all") params.set("module", f.module);
      if (f.classification !== "all") params.set("classification", f.classification);
      if (f.q.trim()) params.set("q", f.q.trim());
      const cur = opts.append ? (opts.cursorOverride ?? cursor) : null;
      if (cur) params.set("cursor", String(cur));
      const res = await liveApi<{ events: LiveEvidence[]; nextCursor: number | null }>(`/api/v1/evidence/events?${params.toString()}`);
      setEvents((prev) => (opts.append ? [...prev, ...res.events] : res.events));
      setCursor(res.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load evidence");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionWallet, filters, cursor]);

  useEffect(() => { void load({}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [orgId, sessionWallet]);

  const applyFilters = () => { void load({ filterOverride: filters }); };

  const syncIndexer = async () => {
    setSyncing(true); setError(null); setSyncMsg(null);
    try {
      const res = await liveApi<Record<string, unknown>>("/api/v1/indexer/sync", { method: "POST" });
      setSyncMsg(JSON.stringify(res));
      await load({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Indexer sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const exportJson = () => {
    const payload = { notice: "VEILORA live evidence export — derived from verified BSC testnet events", orgId, exportedAt: new Date().toISOString(), events };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `veilora-live-evidence-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setExported(`Exported ${events.length} evidence events.`);
  };

  return (
    <div className="page">
      <PageHead
        title="Evidence & Activity — Live"
        sub="Append-only evidence records written only after server-side receipt and event verification. No client-claimed state is trusted."
        badge={<Badge variant={l.live ? "verified" : "warning"}>{l.live ? "VERIFIED EVENTS" : "PREVIEW"}</Badge>}
        actions={
          <>
            <button className="btn sm ghost" onClick={() => { void load({}); }} disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
            <button className="btn sm primary" onClick={syncIndexer} disabled={syncing}>{syncing ? "Syncing…" : "Sync indexer"}</button>
            <button className="btn sm ghost" onClick={exportJson} disabled={events.length === 0}>Export JSON</button>
          </>
        }
      />

      <OrgGate>
        <div className="stack-4 mt-4">
          {error ? <Notice tone="critical" title="Evidence error">{error}</Notice> : null}
          {syncMsg ? <Notice tone="success" title="Indexer sync complete">{syncMsg}</Notice> : null}
          {exported ? <Notice tone="info">{exported}</Notice> : null}

          <Card title="Filter evidence" subtitle="Server-side filters on module, classification and free-text search">
            <div className="grid grid3">
              <Field label="Module">
                <select className="select" value={filters.module} onChange={(e) => setFilters({ ...filters, module: e.target.value })}>
                  {["all", "organization", "security", "payroll", "treasury", "grants", "approvals", "disclosure"].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </Field>
              <Field label="Classification">
                <select className="select" value={filters.classification} onChange={(e) => setFilters({ ...filters, classification: e.target.value })}>
                  {["all", "PUBLIC", "RESTRICTED", "ENCRYPTED"].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </Field>
              <Field label="Search action / detail / actor">
                <input className="input" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="e.g. policy verdict" />
              </Field>
            </div>
            <button className="btn sm primary mt-3" onClick={applyFilters} disabled={loading}>Apply filters</button>
          </Card>

          <Card title={`Evidence events (${events.length} loaded)`} subtitle="Newest first · derived from VeilAuditRegistry + verified transaction receipts">
            {events.length === 0 && !loading ? (
              <Empty title="No evidence events yet" body="Register an organization, create a payroll batch, or sync the indexer to populate the ledger." />
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="tbl">
                  <thead>
                    <tr><th>#</th><th>When</th><th>Module</th><th>Action</th><th>Classification</th><th>Actor</th><th>Transaction</th><th>Detail</th></tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => (
                      <tr key={ev.id}>
                        <td className="num">{ev.id}</td>
                        <td style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>{new Date(ev.created_at).toLocaleString()}</td>
                        <td><Badge variant="default">{ev.module}</Badge></td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{ev.action}</td>
                        <td><Badge variant={CLASS_TONE[ev.classification] ?? "default"}>{ev.classification}</Badge></td>
                        <td className="mono" style={{ fontSize: 11 }}>{ev.actor ? shortHex(ev.actor, 8, 6) : "system"}</td>
                        <td>{ev.tx_hash ? <TxLink hash={ev.tx_hash} /> : "—"}</td>
                        <td style={{ fontSize: 11.5, color: "var(--text-secondary)", maxWidth: 320 }}>{ev.detail ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="row-wrap mt-3" style={{ gap: 8 }}>
              {cursor ? <button className="btn sm ghost" onClick={() => { void load({ append: true }); }} disabled={loading}>{loading ? "Loading…" : "Load more"}</button> : null}
              {events.some((e) => e.tx_hash) ? (
                <span style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
                  Latest tx:{" "}
                  {(() => {
                    const h = events.find((e) => e.tx_hash)?.tx_hash;
                    const u = txUrl(h);
                    return u ? <a href={u} target="_blank" rel="noreferrer" style={{ color: "var(--iris)" }}>view on BscScan</a> : shortHex(h);
                  })()}
                </span>
              ) : null}
            </div>
          </Card>
        </div>
      </OrgGate>
    </div>
  );
}
