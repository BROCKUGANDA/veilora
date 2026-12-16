"use client";
/* Live overview: onboarding (wallet → SIWE → organization), deployment health, and active-org command snapshot. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLive } from "@/lib/live/useLive";
import {
  liveApi,
  type LiveApproval,
  type LiveBatchDetail,
  type LiveBatchRow,
  type LiveEvidence,
  type LiveHealth,
  type LiveTreasuryState,
} from "@/lib/live/api";
import { addressUrl, labelHash, uniqueLabelHash } from "@/lib/live/chain";
import { DEPLOYMENT, EVIDENCE, type ContractName } from "@/lib/chain/deployment";
import { Badge, Card, Field, KV, PageHead } from "@/components/ui";
import { Notice, TxLink } from "@/components/live/LiveBits";

interface Dash {
  treasury: LiveTreasuryState | null;
  batches: LiveBatchRow[];
  approvals: LiveApproval[];
  evidence: LiveEvidence[];
  error: string | null;
}

export default function LiveOverviewPage() {
  const l = useLive();
  const [health, setHealth] = useState<LiveHealth | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [dash, setDash] = useState<Dash | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("dao");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdTx, setCreatedTx] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    liveApi<LiveHealth>("/api/v1/health")
      .then((h) => { if (alive) setHealth(h); })
      .catch((e) => { if (alive) setHealthError(e instanceof Error ? e.message : "Health check failed"); });
    return () => { alive = false; };
  }, []);

  const loadDash = useCallback(async () => {
    const orgId = l.activeOrg?.id;
    if (!orgId || !l.session?.wallet) { setDash(null); return; }
    setDashLoading(true);
    const q = `orgId=${encodeURIComponent(orgId)}`;
    const results = await Promise.allSettled([
      liveApi<LiveTreasuryState>(`/api/v1/treasury/assets?${q}`),
      liveApi<{ batches: (LiveBatchRow & { entries?: LiveBatchDetail["entries"] })[] }>(`/api/v1/payroll/batches?${q}`),
      liveApi<{ approvals: LiveApproval[] }>(`/api/v1/approvals?${q}`),
      liveApi<{ events: LiveEvidence[] }>(`/api/v1/evidence/events?${q}&limit=5`),
    ]);
    const pick = <T,>(r: PromiseSettledResult<T>): T | null => (r.status === "fulfilled" ? r.value : null);
    const treasury = pick(results[0]);
    const batches = pick(results[1]);
    const approvals = pick(results[2]);
    const evidence = pick(results[3]);
    const firstErr = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    setDash({
      treasury,
      batches: batches?.batches ?? [],
      approvals: approvals?.approvals ?? [],
      evidence: evidence?.events ?? [],
      error: firstErr ? (firstErr.reason instanceof Error ? firstErr.reason.message : String(firstErr.reason)) : null,
    });
    setDashLoading(false);
  }, [l.activeOrg?.id, l.session?.wallet]);

  useEffect(() => { void loadDash(); }, [loadDash]);

  const createOrg = async () => {
    setCreateError(null);
    if (name.trim().length < 2) { setCreateError("Organization name must be at least 2 characters."); return; }
    if (!l.canTransact) { setCreateError("Connect your wallet on BSC testnet, sign in, and ensure live mode is active (deployed manifest + NEXT_PUBLIC_VEILORA_MODE=live)."); return; }
    setCreating(true);
    try {
      const orgId = uniqueLabelHash(name.trim());
      const txHash = await l.writeContract("VeilOrganizationRegistry", "registerOrganization", [orgId, name.trim(), labelHash(kind)]);
      await liveApi("/api/v1/organizations", { json: { txHash, orgId, name: name.trim(), kind } });
      setCreatedTx(txHash);
      setName("");
      await l.refreshSession();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Organization registration failed");
    } finally {
      setCreating(false);
    }
  };

  const steps = [
    { label: "Connect an injected EVM wallet", done: l.isConnected },
    { label: "Switch to BNB Smart Chain testnet (chainId 97)", done: l.isConnected && l.isCorrectChain },
    { label: "Authenticate with Sign-In with Ethereum (SIWE)", done: Boolean(l.session?.wallet) },
    { label: "Create or select an organization", done: Boolean(l.activeOrg) },
  ];

  return (
    <div className="page">
      <PageHead
        title="Live Mode — BNB Smart Chain Testnet"
        sub="Real Zama Protocol FHEVM encryption, verified contract transactions, and server-side tenant isolation. Every state change is derived from verified BSC testnet receipts."
        badge={<Badge variant={l.live ? "verified" : "warning"}>{l.live ? "ON-CHAIN LIVE" : l.deployed ? "LIVE MODE OFF" : "MANIFEST UNDEPLOYED"}</Badge>}
      />

      <div className="stack-4 mt-4">
        {!l.live ? (
          <Notice tone="warning" title="Live onboarding preview">
            {l.deployed
              ? "Contracts are recorded in the manifest, but NEXT_PUBLIC_VEILORA_MODE is not set to “live”. Set it to enable writes."
              : "The contract suite has not been deployed to BSC testnet from this workspace yet (contracts/deployments/bscTestnet.json status = undeployed). Wallet connection and SIWE sign-in work; on-chain onboarding is disabled until a real deployment manifest exists."}{" "}
            See <Link href="/live/developer">Developer</Link> for the deployment and verification reference.
          </Notice>
        ) : null}

        <div className="grid grid-side" style={{ alignItems: "start" }}>
          <div className="stack-4">
            <Card title="Onboarding" subtitle="Wallet ownership and application permissions are distinct by design">
              <ol className="stack-2" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {steps.map((s, i) => (
                  <li key={s.label} className="row" style={{ gap: 10, fontSize: 12.5 }}>
                    <span aria-hidden="true" style={{ color: s.done ? "var(--verified)" : "var(--text-faint)" }}>{s.done ? "●" : "○"}</span>
                    <span style={{ color: s.done ? "var(--text-primary)" : "var(--text-secondary)" }}>{String(i + 1).padStart(2, "0")} · {s.label}</span>
                  </li>
                ))}
              </ol>
              <div className="row-wrap mt-3" style={{ gap: 8 }}>
                {!l.isConnected ? <button className="btn primary sm" onClick={l.connectWallet} disabled={l.busy}>Connect wallet</button> : null}
                {l.isConnected && !l.isCorrectChain ? <button className="btn danger sm" onClick={l.switchChain}>Switch to chain 97</button> : null}
                {l.isConnected && l.isCorrectChain && !l.session?.wallet ? (
                  <button className="btn primary sm" onClick={l.signIn} disabled={l.busy}>{l.busy ? "Waiting for signature…" : "Sign in with Ethereum"}</button>
                ) : null}
                {l.session?.wallet ? <Badge variant="verified">Session active · {l.session.wallet.slice(0, 8)}…</Badge> : null}
              </div>
            </Card>

            <Card title="Create organization" subtitle="Registers VeilOrganizationRegistry.registerOrganization on-chain, then verifies the receipt and event server-side">
              <div className="stack-3">
                <div className="grid grid2b">
                  <Field label="Organization name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Azimara Foundation" /></Field>
                  <Field label="Type">
                    <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
                      {["dao", "ngo", "foundation", "enterprise", "protocol"].map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                  </Field>
                </div>
                <div className="row" style={{ gap: 8, alignItems: "center" }}>
                  <button className="btn primary sm" onClick={createOrg} disabled={creating || !l.canTransact || name.trim().length < 2}>
                    {creating ? "Registering on-chain…" : "Register organization on-chain"}
                  </button>
                </div>
                {!l.canTransact && l.live ? <div style={{ fontSize: 11.5, color: "var(--text-faint)", lineHeight: 1.4 }}>Requires connected wallet, SIWE session on chain 97, and active live mode.</div> : null}
                {createError ? <Notice tone="critical">{createError}</Notice> : null}
                {createdTx ? (
                  <Notice tone="success" title="Organization registered">
                    Verified transaction: <TxLink hash={createdTx} />
                  </Notice>
                ) : null}
                {l.session?.organizations.length ? (
                  <div className="stack-2">
                    <div className="field-label">Your organizations</div>
                    {l.session.organizations.map((o) => (
                      <div key={o.id} className="spread" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", fontSize: 12 }}>
                        <span>
                          <strong>{o.name}</strong> <span style={{ color: "var(--text-muted)" }}>· {o.kind}</span>{" "}
                          {l.activeOrg?.id === o.id ? <Badge variant="verified">active</Badge> : null}
                        </span>
                        <span className="row" style={{ gap: 8 }}>
                          <Badge variant="default">{o.role}</Badge>
                          {l.activeOrg?.id !== o.id ? <button className="btn sm ghost" onClick={() => { void l.selectOrg(o.id); }}>Select</button> : null}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </Card>

            {l.activeOrg ? (
              <Card title={`${l.activeOrg.name} — operational snapshot`} subtitle="Read from the live API (SQLite + verified chain events)" actions={<button className="btn sm ghost" onClick={() => { void loadDash(); }} disabled={dashLoading}>{dashLoading ? "Refreshing…" : "Refresh"}</button>}>
                {dash?.error ? <Notice tone="warning">{dash.error}</Notice> : null}
                <div className="grid grid2b mt-3">
                  <KV rows={[
                    ["Role", <Badge key="r" variant="default">{l.activeOrg.role}</Badge>],
                    ["Payroll batches", <span key="b" className="num">{dash?.batches.length ?? "…"}</span>],
                    ["Approvals", <span key="a" className="num">{dash?.approvals.length ?? "…"}</span>],
                    ["Evidence events (recent)", <span key="e" className="num">{dash?.evidence.length ?? "…"}</span>],
                  ]} />
                  <KV rows={[
                    ["Treasury initialized", <span key="t">{dash?.treasury ? (dash.treasury.hasBudget ? "budget set" : "no budget yet") : "…"}</span>],
                    ["Treasury record handle", <span key="h" className="mono" style={{ fontSize: 11 }}>{dash?.treasury?.recordHandle?.slice(0, 18) ?? "…"}…</span>],
                    ["Treasury created by", <span key="s" className="mono" style={{ fontSize: 11 }}>visible in Treasury →</span>],
                    ["RPC", <Badge key="rpc" variant={health?.rpc.ok ? "verified" : "warning"}>{health?.rpc.ok ? `block ${health.rpc.blockNumber}` : "not live"}</Badge>],
                  ]} />
                </div>
                <div className="row-wrap mt-3" style={{ gap: 8 }}>
                  <Link className="btn sm primary" href="/live/payroll">Open Confidential Payroll</Link>
                  <Link className="btn sm ghost" href="/live/treasury">Open Treasury</Link>
                  <Link className="btn sm ghost" href="/live/approvals">Approvals</Link>
                  <Link className="btn sm ghost" href="/live/evidence">Evidence</Link>
                </div>
              </Card>
            ) : null}
          </div>

          <div className="stack-4">
            <Card title="Live readiness" subtitle="GET /api/v1/health">
              {healthError ? <Notice tone="critical">{healthError}</Notice> : null}
              {health ? (
                <KV rows={[
                  ["API", <Badge key="ok" variant={health.ok ? "verified" : "critical"}>{health.ok ? "ok" : "degraded"}</Badge>],
                  ["Mode", <Badge key="m" variant={health.mode === "live" ? "verified" : "warning"}>{health.mode}</Badge>],
                  ["Deployment", <span key="d">{health.deployment.status} · chain {health.deployment.chainId} · {health.deployment.contractsConfigured} contracts</span>],
                  ["RPC", <span key="r">{health.rpc.ok ? `ok · chain ${health.rpc.chainId} · block ${health.rpc.blockNumber}` : health.rpc.error ?? "not checked"}</span>],
                  ["Database", <Badge key="db" variant={health.db === "ok" ? "verified" : "critical"}>{health.db}</Badge>],
                  ["Last indexed block", <span key="i" className="mono" style={{ fontSize: 11.5 }}>{health.lastIndexedBlock}</span>],
                ]} />
              ) : !healthError ? <div className="skeleton" style={{ height: 90 }} /> : null}
            </Card>

            <Card title="What live mode protects" subtitle="Honest cryptographic boundaries">
              <div className="stack-2" style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                <div>· <strong>Encrypted inputs:</strong> payroll amounts, budgets, caps, treasury records and sealed bids are encrypted client-side with the Zama SDK before submission.</div>
                <div>· <strong>On-chain FHE:</strong> aggregate sums, budget/cap verdicts, ceiling checks and lowest-bid comparisons execute homomorphically in fhEVM contracts.</div>
                <div>· <strong>Selective disclosure:</strong> aggregates become decryptable only through on-chain ACL grants (FHE.allow) or publicly finalizable verdicts signed by the KMS.</div>
                <div>· <strong>Public by design:</strong> wallet addresses, transaction timing, gas, and contract interactions remain visible on-chain. Documented, not hidden.</div>
              </div>
            </Card>
          </div>
        </div>

        <Card
          title="Deployed contracts — BSC testnet (chain 97)"
          subtitle={`Manifest ${DEPLOYMENT.status} · block ${DEPLOYMENT.blockNumber ?? "—"} · deployer ${DEPLOYMENT.deployer ?? "—"}`}
        >
          <div className="grid grid2b" style={{ gap: 14 }}>
            {(Object.entries(DEPLOYMENT.contracts) as [ContractName, `0x${string}`][]).map(([contractName, address]) => (
              <div key={contractName} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>{contractName}</div>
                <a
                  href={addressUrl(address) ?? "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="mono"
                  style={{ fontSize: 11.5, color: "var(--iris)", wordBreak: "break-all" }}
                >
                  {address}
                </a>
              </div>
            ))}
          </div>
          {EVIDENCE.payroll ? (
            <div className="stack-2 mt-4">
              <div className="field-label">Seeded on-chain evidence — encrypted payroll batch #{EVIDENCE.payroll.batchId ?? "1"}</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                {EVIDENCE.payroll.entryCount ?? 24} encrypted entries · budget verdict {String(EVIDENCE.payroll.verdict?.budgetPassed)} · cap verdict{" "}
                {String(EVIDENCE.payroll.verdict?.capPassed)} · settled in {EVIDENCE.payroll.settleChunks ?? 3} HCU-safe chunks · grant #{EVIDENCE.grant?.grantId ?? "1"} disbursed
              </div>
              <div className="row-wrap" style={{ gap: 16, fontSize: 12 }}>
                {([
                  ["batch created", EVIDENCE.payroll.txHashes?.batchCreated],
                  ["FHE policy verdict", EVIDENCE.payroll.txHashes?.policyVerdict],
                  ["approval request", EVIDENCE.payroll.txHashes?.approvalRequest],
                  ["settled (final chunk)", EVIDENCE.payroll.txHashes?.settled],
                  ["disclosure ACL", EVIDENCE.payroll.txHashes?.disclosure],
                  ["grant disbursed", EVIDENCE.payroll.txHashes?.grantDisbursed],
                ] as [string, string | undefined][]).filter(([, hash]) => Boolean(hash)).map(([label, hash]) => (
                  <span key={label} className="row" style={{ gap: 6 }}>
                    <span style={{ color: "var(--text-muted)" }}>{label}</span>
                    <TxLink hash={hash} />
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
