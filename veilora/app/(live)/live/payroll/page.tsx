"use client";
/* Live confidential payroll: Zama-encrypted entries → FHE policy verdict → 2-of-2 on-chain approval → settlement → ACL disclosure. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLive } from "@/lib/live/useLive";
import {
  liveApi,
  type LiveBatchDetail,
  type LiveBatchRow,
  type LiveContributor,
} from "@/lib/live/api";
import { formatUnitsUsd, isValidAddress, labelHash, shortHex, usdToUnits, addressUrl } from "@/lib/live/chain";
import { Badge, Card, Empty, Field, PageHead } from "@/components/ui";
import { Notice, OrgGate, TxLink } from "@/components/live/LiveBits";

type PolicyState = { set: boolean; policyId: string; policyVersion: string; budgetHandle: string; capHandle: string } | null;

const STATE_TONE: Record<string, "default" | "warning" | "verified" | "critical" | "info"> = {
  CREATED: "info", POLICY_CHECKED: "verified", POLICY_FAILED: "critical", PENDING_APPROVAL: "warning",
  SETTLED: "verified", CONFIRMED: "verified", NONE: "default",
};

export default function LivePayrollPage() {
  const l = useLive();
  const orgId = l.activeOrg?.id ?? "";
  const sessionWallet = l.session?.wallet ?? null;

  const [batches, setBatches] = useState<LiveBatchRow[]>([]);
  const [contributors, setContributors] = useState<LiveContributor[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<LiveBatchDetail | null>(null);
  const [policy, setPolicy] = useState<PolicyState>(null);
  const [policyForm, setPolicyForm] = useState({ policyId: "veil_policy", policyVersion: "v1", budgetUsd: 80000, capUsd: 6000 });
  const [contribForm, setContribForm] = useState({ name: "", team: "Engineering", wallet: "" });
  const [period, setPeriod] = useState("December 2026 payroll");
  const [selectedContribs, setSelectedContribs] = useState<Record<string, boolean>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [grantee, setGrantee] = useState("");
  const [disclosureDays, setDisclosureDays] = useState(7);
  const [decryptedTotal, setDecryptedTotal] = useState<{ batchId: number; value: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadAll = useCallback(async () => {
    if (!orgId || !sessionWallet) return;
    setLoading(true);
    try {
      const q = `orgId=${encodeURIComponent(orgId)}`;
      const [b, c] = await Promise.all([
        liveApi<{ batches: (LiveBatchRow & { entries?: LiveBatchDetail["entries"] })[] }>(`/api/v1/payroll/batches?${q}`),
        liveApi<{ contributors: LiveContributor[] }>(`/api/v1/organizations/${encodeURIComponent(orgId)}/contributors`),
      ]);
      setBatches(b.batches);
      setContributors(c.contributors);
      setSelectedContribs((prev) => {
        const next = { ...prev };
        for (const con of c.contributors) if (next[con.id] === undefined) next[con.id] = con.active === 1;
        return next;
      });
      setAmounts((prev) => {
        const next = { ...prev };
        for (const con of c.contributors) if (next[con.id] === undefined) next[con.id] = "3000";
        return next;
      });
      setSelectedId((cur) => cur ?? b.batches[0]?.chain_batch_id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load payroll data");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionWallet]);

  useEffect(() => { void loadAll(); }, [loadAll]);

  const loadPolicy = useCallback(async () => {
    if (!orgId || !sessionWallet || !l.deployed) { setPolicy(null); return; }
    try {
      const res = await l.readContract<readonly [string, string, boolean, string, string]>("VeilPayrollManager", "getPolicy", [orgId]);
      setPolicy({ policyId: String(res[0]), policyVersion: String(res[1]), set: Boolean(res[2]), budgetHandle: String(res[3]), capHandle: String(res[4]) });
    } catch {
      setPolicy(null);
    }
  }, [orgId, sessionWallet, l.deployed, l.readContract]);

  useEffect(() => { void loadPolicy(); }, [loadPolicy]);

  const loadDetail = useCallback(async (chainBatchId: number) => {
    if (!orgId || !sessionWallet) return;
    try {
      const res = await liveApi<{ batch: LiveBatchDetail }>(`/api/v1/payroll/batches/${chainBatchId}?orgId=${encodeURIComponent(orgId)}`);
      setDetail(res.batch);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load batch");
    }
  }, [orgId, sessionWallet]);

  useEffect(() => {
    if (selectedId === null) { setDetail(null); return; }
    setDecryptedTotal(null);
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const refresh = useCallback(async (chainBatchId?: number | null) => {
    await loadAll();
    await loadPolicy();
    const id = chainBatchId ?? selectedId;
    if (id) await loadDetail(id);
  }, [loadAll, loadPolicy, loadDetail, selectedId]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setError(null); setOk(null);
    if (!l.canTransact) {
      setError("Live writes require: connected wallet on BSC testnet (97), matching SIWE session, active organization, deployed manifest, and NEXT_PUBLIC_VEILORA_MODE=live.");
      return;
    }
    setBusy(label);
    try {
      const message = await fn();
      if (message) setOk(message);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg.length > 400 ? `${msg.slice(0, 400)}…` : msg);
    } finally {
      setBusy(null);
    }
  };

  const selectedEntries = useMemo(() => {
    return contributors
      .filter((c) => selectedContribs[c.id])
      .map((c) => ({ contributor: c, amount: Number(amounts[c.id] ?? "0") }));
  }, [contributors, selectedContribs, amounts]);

  /* ---------------- actions ---------------- */
  const registerPolicy = () => run("registerPolicy", async () => {
    const pId = labelHash(policyForm.policyId);
    const vId = labelHash(policyForm.policyVersion);
    const existing = await l.readContract<readonly [boolean, boolean, string, bigint]>("VeilPolicyEngine", "getPolicyVersion", [orgId, pId, vId]);
    if (existing[0]) { await loadPolicy(); return "Policy version already registered on-chain."; }
    const tx = await l.writeContract("VeilPolicyEngine", "registerPolicyVersion", [orgId, pId, vId, labelHash("veil-rules-v1")]);
    await loadPolicy();
    return `Policy version registered on-chain: ${tx}`;
  });

  const setPolicyOnChain = () => run("setPolicy", async () => {
    if (!(policyForm.budgetUsd > 0) || !(policyForm.capUsd > 0)) throw new Error("Budget and per-contributor cap must be positive.");
    const enc = await l.encrypt("VeilPayrollManager", [
      { type: "euint64", value: usdToUnits(policyForm.budgetUsd) },
      { type: "euint64", value: usdToUnits(policyForm.capUsd) },
    ]);
    const tx = await l.writeContract("VeilPayrollManager", "setPolicy", [
      orgId, labelHash(policyForm.policyId), labelHash(policyForm.policyVersion),
      enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof,
    ]);
    await loadPolicy();
    return `Encrypted policy set on-chain: ${tx}`;
  });

  const addContributor = () => run("addContributor", async () => {
    if (contribForm.name.trim().length < 2) throw new Error("Contributor name is required.");
    if (!isValidAddress(contribForm.wallet)) throw new Error("Enter a valid 0x recipient wallet address.");
    await liveApi(`/api/v1/organizations/${encodeURIComponent(orgId)}/contributors`, {
      json: { name: contribForm.name.trim(), team: contribForm.team, wallet: contribForm.wallet.trim() },
    });
    setContribForm({ name: "", team: "Engineering", wallet: "" });
    await loadAll();
    return "Contributor added to the organization directory.";
  });

  const createBatch = () => run("createBatch", async () => {
    if (period.trim().length < 3 || period.trim().length > 60) throw new Error("Period label must be 3–60 characters.");
    if (selectedEntries.length === 0) throw new Error("Select at least one contributor.");
    if (selectedEntries.length > 24) throw new Error("The contract accepts at most 24 entries per batch.");
    for (const e of selectedEntries) {
      if (!isValidAddress(e.contributor.wallet)) throw new Error(`Contributor ${e.contributor.name} has an invalid wallet.`);
      if (!Number.isFinite(e.amount) || e.amount <= 0) throw new Error(`Enter a positive amount for ${e.contributor.name}.`);
    }
    const chainPolicy = await l.readContract<readonly [string, string, boolean, string, string]>("VeilPayrollManager", "getPolicy", [orgId]);
    if (!chainPolicy[2]) throw new Error("Set the encrypted payroll policy on-chain first.");
    const enc = await l.encrypt("VeilPayrollManager", selectedEntries.map((e) => ({ type: "euint64" as const, value: usdToUnits(e.amount) })));
    const recipients = selectedEntries.map((e) => e.contributor.wallet.trim() as `0x${string}`);
    const periodLabel = period.trim();
    const tx = await l.writeContract("VeilPayrollManager", "createBatch", [
      orgId, labelHash(periodLabel), recipients, enc.encryptedValues, enc.inputProof,
    ]);
    const created = await liveApi<LiveBatchDetail>("/api/v1/payroll/batches", {
      json: {
        orgId, txHash: tx, period: periodLabel,
        entries: selectedEntries.map((e) => ({ name: e.contributor.name, team: e.contributor.team, recipient: e.contributor.wallet.trim() })),
      },
    });
    setSelectedId(created.chain_batch_id);
    await refresh(created.chain_batch_id);
    return `Encrypted batch #${created.chain_batch_id} created on-chain and verified by the server.`;
  });

  const finalizeVerdict = (b: LiveBatchDetail) => run("finalizeVerdict", async () => {
    const meta = await l.readContract<readonly unknown[]>("VeilPayrollManager", "getBatchMeta", [BigInt(b.chain_batch_id)]);
    const budgetOkHandle = String(meta[8]) as `0x${string}`;
    const capOkHandle = String(meta[9]) as `0x${string}`;
    const budgetRes = await l.decryptPublic([budgetOkHandle]);
    const capRes = await l.decryptPublic([capOkHandle]);
    const tx = await l.writeContract("VeilPayrollManager", "finalizePolicyVerdict", [
      BigInt(b.chain_batch_id), budgetRes.abiEncodedClearValues, budgetRes.decryptionProof, capRes.abiEncodedClearValues, capRes.decryptionProof,
    ]);
    await liveApi(`/api/v1/payroll/batches/${b.chain_batch_id}/policy-verdict`, { json: { orgId, txHash: tx } });
    await refresh(b.chain_batch_id);
    return `FHE policy verdict finalized with KMS-signed public decryption proofs: ${tx}`;
  });

  const requestApproval = (b: LiveBatchDetail) => run("requestApproval", async () => {
    const tx = await l.writeContract("VeilPayrollManager", "requestBatchApproval", [BigInt(b.chain_batch_id)]);
    const updated = await liveApi<LiveBatchDetail>(`/api/v1/payroll/batches/${b.chain_batch_id}/approval-request`, { json: { orgId, txHash: tx } });
    setDetail(updated);
    await refresh(b.chain_batch_id);
    return `2-of-2 approval request created on-chain (request #${updated.approval_request_id ?? "?"}): ${tx}`;
  });

  const settleBatch = (b: LiveBatchDetail) => run("settleBatch", async () => {
    let tx: `0x${string}` | null = null;
    let settled = 0;
    let count = 0;
    for (let chunk = 0; chunk < 10; chunk += 1) {
      tx = await l.writeContract("VeilPayrollManager", "settleBatch", [BigInt(b.chain_batch_id)]);
      const meta = await l.readContract<readonly unknown[]>("VeilPayrollManager", "getBatchMeta", [BigInt(b.chain_batch_id)]);
      settled = Number(meta[15] ?? 0);
      count = Number(meta[3] ?? 0);
      if (settled >= count) break;
    }
    if (!tx) throw new Error("Settlement produced no transaction.");
    if (settled < count) throw new Error(`Settlement incomplete: ${settled}/${count} entries released.`);
    await liveApi<LiveBatchDetail>(`/api/v1/payroll/batches/${b.chain_batch_id}/execution`, { json: { orgId, txHash: tx } });
    await refresh(b.chain_batch_id);
    return `Batch #${b.chain_batch_id} settled confidentially via treasury release (${settled}/${count} entries): ${tx}`;
  });

  const grantDisclosure = (b: LiveBatchDetail) => run("grantDisclosure", async () => {
    if (!isValidAddress(grantee)) throw new Error("Enter a valid grantee wallet address.");
    const tx = await l.writeContract("VeilPayrollManager", "grantDisclosure", [BigInt(b.chain_batch_id), grantee.trim() as `0x${string}`]);
    const expiresAt = new Date(Date.now() + Math.max(1, disclosureDays) * 86400e3).toISOString();
    await liveApi(`/api/v1/payroll/batches/${b.chain_batch_id}/disclosures`, {
      json: { orgId, txHash: tx, granteeWallet: grantee.trim(), expiresAt },
    });
    await refresh(b.chain_batch_id);
    return `ACL disclosure granted to ${grantee.trim()} for batch aggregate only: ${tx}`;
  });

  const decryptTotal = (b: LiveBatchDetail) => run("decryptTotal", async () => {
    if (!l.address) throw new Error("Connect your wallet.");
    const allowed = await l.readContract<boolean>("VeilPayrollManager", "canUserDecryptTotal", [BigInt(b.chain_batch_id), l.address]);
    if (!allowed) {
      setDecryptedTotal(null);
      throw new Error("Restricted: your wallet has no ACL disclosure grant for this batch aggregate. No plaintext disclosed.");
    }
    const meta = await l.readContract<readonly unknown[]>("VeilPayrollManager", "getBatchMeta", [BigInt(b.chain_batch_id)]);
    const totalHandle = String(meta[7]) as `0x${string}`;
    if (/^0x0+$/.test(totalHandle)) throw new Error("No aggregate handle exists for this batch.");
    const values = await l.decryptUser([{ encryptedValue: totalHandle, contractAddress: l.contractAddress("VeilPayrollManager") }]);
    const raw = values[totalHandle] as bigint | undefined;
    setDecryptedTotal({ batchId: b.chain_batch_id, value: raw !== undefined ? formatUnitsUsd(BigInt(raw), 2) : "decrypted (non-numeric)" });
    return "Authorized user decryption succeeded — aggregate revealed to your wallet only.";
  });

  const recordDeniedAttempt = (b: LiveBatchDetail) => run("recordDenial", async () => {
    await liveApi(`/api/v1/payroll/batches/${b.chain_batch_id}/disclosure-attempts`, { json: { orgId } });
    return "Denied decryption attempt recorded in the append-only evidence ledger.";
  });

  const canWrite = l.canTransact;
  const policyReady = Boolean(policy?.set);

  return (
    <div className="page">
      <PageHead
        title="Confidential Payroll — Live"
        sub="Amounts are encrypted client-side with the Zama SDK (euint64), summed and compared homomorphically on BNB Smart Chain testnet. Plaintext compensation never reaches the server."
        badge={<Badge variant={l.live ? "fhe" : "warning"}>{l.live ? "FHE · LIVE" : "PREVIEW"}</Badge>}
        actions={<button className="btn sm ghost" onClick={() => { void refresh(); }} disabled={loading || Boolean(busy)}>{loading ? "Refreshing…" : "Refresh"}</button>}
      />

      <OrgGate>
        <div className="stack-4 mt-4">
          {!l.deployed ? <Notice tone="warning" title="Deployment manifest undeployed">On-chain payroll actions are disabled. Read-only API data may also be unavailable until contracts are deployed and indexed.</Notice> : null}
          {!l.live && l.deployed ? <Notice tone="warning" title="Live mode flag off">Set NEXT_PUBLIC_VEILORA_MODE=live to enable writes.</Notice> : null}
          {error ? <Notice tone="critical" title="Action failed">{error}</Notice> : null}
          {ok ? <Notice tone="success" title="Confirmed">{ok}</Notice> : null}
          {busy ? <Notice tone="info" title="Working">{busy} — confirm in your wallet if prompted, then wait for BSC testnet confirmation…</Notice> : null}

          <div className="grid grid-side" style={{ alignItems: "start" }}>
            <div className="stack-4">
              <Card title="1 · Encrypted payroll policy" subtitle="setPolicy(encryptedBudget, encryptedCap) — evaluated homomorphically per batch">
                <div className="grid grid2b">
                  <Field label="Policy id"><input className="input mono" value={policyForm.policyId} onChange={(e) => setPolicyForm({ ...policyForm, policyId: e.target.value })} /></Field>
                  <Field label="Policy version"><input className="input mono" value={policyForm.policyVersion} onChange={(e) => setPolicyForm({ ...policyForm, policyVersion: e.target.value })} /></Field>
                  <Field label="Encrypted budget (USD)"><input className="input num" type="number" value={policyForm.budgetUsd} onChange={(e) => setPolicyForm({ ...policyForm, budgetUsd: Number(e.target.value) })} /></Field>
                  <Field label="Per-contributor cap (USD)"><input className="input num" type="number" value={policyForm.capUsd} onChange={(e) => setPolicyForm({ ...policyForm, capUsd: Number(e.target.value) })} /></Field>
                </div>
                <div className="row-wrap mt-3" style={{ gap: 8, alignItems: "center" }}>
                  <button className="btn sm ghost" onClick={registerPolicy} disabled={!canWrite || Boolean(busy)}>Register policy version</button>
                  <button className="btn sm primary" onClick={setPolicyOnChain} disabled={!canWrite || Boolean(busy)}>Encrypt &amp; set policy</button>
                  <Badge variant={policyReady ? "verified" : "warning"}>{policyReady ? "policy set on-chain" : "policy not set"}</Badge>
                </div>
                {policy?.set ? (
                  <div className="mono" style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 8, wordBreak: "break-all" }}>
                    budget handle {policy.budgetHandle.slice(0, 22)}… · cap handle {policy.capHandle.slice(0, 22)}…
                  </div>
                ) : null}
              </Card>

              <Card title="2 · Contributor directory" subtitle="Recipients are public metadata; compensation is never sent to the server">
                <div className="grid grid2b">
                  <Field label="Name"><input className="input" value={contribForm.name} onChange={(e) => setContribForm({ ...contribForm, name: e.target.value })} placeholder="Contributor name" /></Field>
                  <Field label="Team"><input className="input" value={contribForm.team} onChange={(e) => setContribForm({ ...contribForm, team: e.target.value })} /></Field>
                  <Field label="Recipient wallet (0x…)"><input className="input mono" value={contribForm.wallet} onChange={(e) => setContribForm({ ...contribForm, wallet: e.target.value })} placeholder="0x…" /></Field>
                </div>
                <button className="btn sm primary mt-3" onClick={addContributor} disabled={busy === "addContributor"}>
                  {busy === "addContributor" ? "Adding…" : "Add contributor"}
                </button>
                <div className="mt-3" style={{ maxHeight: 240, overflow: "auto" }}>
                  {contributors.length === 0 ? (
                    <Empty title="No contributors yet" body="Add a contributor with a recipient wallet to build a confidential batch." />
                  ) : (
                    <table className="tbl">
                      <thead><tr><th>Name</th><th>Team</th><th>Recipient</th></tr></thead>
                      <tbody>
                        {contributors.map((c) => (
                          <tr key={c.id}>
                            <td style={{ fontWeight: 600 }}>{c.name}</td>
                            <td style={{ color: "var(--text-muted)" }}>{c.team}</td>
                            <td className="mono" style={{ fontSize: 11 }}>{shortHex(c.wallet, 8, 6)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </Card>

              <Card title="3 · Create encrypted batch" subtitle="Amounts are encrypted in your browser for VeilPayrollManager; only recipients/period metadata is cross-checked server-side">
                <Field label="Period label"><input className="input" value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
                {contributors.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 10 }}>Add contributors first.</div>
                ) : (
                  <div style={{ maxHeight: 320, overflow: "auto", marginTop: 10 }}>
                    <table className="tbl">
                      <thead><tr><th>Include</th><th>Contributor</th><th>Recipient</th><th className="right">Amount (USD, local only)</th></tr></thead>
                      <tbody>
                        {contributors.map((c) => (
                          <tr key={c.id}>
                            <td><input type="checkbox" aria-label={`Include ${c.name}`} checked={Boolean(selectedContribs[c.id])} onChange={(e) => setSelectedContribs({ ...selectedContribs, [c.id]: e.target.checked })} /></td>
                            <td>{c.name}</td>
                            <td className="mono" style={{ fontSize: 11 }}>{shortHex(c.wallet, 8, 6)}</td>
                            <td className="right"><input className="input num" style={{ width: 110, textAlign: "right" }} type="number" min={1} value={amounts[c.id] ?? "3000"} onChange={(e) => setAmounts({ ...amounts, [c.id]: e.target.value })} aria-label={`Amount for ${c.name}`} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="row-wrap mt-3" style={{ gap: 8, alignItems: "center" }}>
                  <button className="btn primary sm" onClick={createBatch} disabled={!canWrite || Boolean(busy) || selectedEntries.length === 0 || !policyReady}>
                    {busy === "createBatch" ? "Encrypting & submitting…" : `Encrypt & create batch (${selectedEntries.length} entries)`}
                  </button>
                  {!policyReady ? <span style={{ fontSize: 11.5, color: "var(--warning)" }}>Set the encrypted policy first.</span> : null}
                </div>
              </Card>
            </div>

            <div className="stack-4">
              <Card title="Batches" subtitle="Verified on-chain state from the server index">
                {batches.length === 0 ? (
                  <Empty title="No batches yet" body="Create your first encrypted payroll batch." />
                ) : (
                  <div className="stack-2">
                    {batches.map((b) => (
                      <button
                        key={b.chain_batch_id}
                        className="nav-item"
                        style={{ width: "100%", border: "1px solid var(--border)", background: selectedId === b.chain_batch_id ? "rgba(139,92,246,0.12)" : "transparent", justifyContent: "space-between" }}
                        onClick={() => setSelectedId(b.chain_batch_id)}
                      >
                        <span style={{ textAlign: "left" }}>
                          <strong>#{b.chain_batch_id}</strong> · {b.period}
                        </span>
                        <Badge variant={STATE_TONE[b.state] ?? "default"}>{b.state.replace(/_/g, " ")}</Badge>
                      </button>
                    ))}
                  </div>
                )}
              </Card>

              {detail ? (
                <Card
                  title={`Batch #${detail.chain_batch_id} · ${detail.period}`}
                  subtitle={`State ${detail.state} · policy ${detail.policy_version ?? "—"}`}
                  actions={<Badge variant={STATE_TONE[detail.state] ?? "default"}>{detail.state.replace(/_/g, " ")}</Badge>}
                >
                  <div className="stack-3">
                    <div className="kv" style={{ gridTemplateColumns: "150px 1fr", fontSize: 12 }}>
                      <div className="k">Total handle</div><div className="v mono" style={{ fontSize: 11, wordBreak: "break-all" }}>{detail.total_handle ?? "—"}</div>
                      <div className="k">Budget verdict</div><div className="v">{detail.budget_passed === null ? "not finalized" : detail.budget_passed === 1 ? "SATISFIED" : "VIOLATED"}</div>
                      <div className="k">Cap verdict</div><div className="v">{detail.cap_passed === null ? "not finalized" : detail.cap_passed === 1 ? "SATISFIED" : "VIOLATED"}</div>
                      <div className="k">Approval request</div><div className="v">{detail.approval_request_id ? `#${detail.approval_request_id} (${detail.approval?.status ?? "pending"} · ${detail.approval?.approval_count ?? 0}/${detail.approval?.required_count ?? 2})` : "—"}</div>
                      <div className="k">Created tx</div><div className="v"><TxLink hash={detail.tx_created} /></div>
                      <div className="k">Verdict tx</div><div className="v"><TxLink hash={detail.tx_verdict} /></div>
                      <div className="k">Settlement tx</div><div className="v"><TxLink hash={detail.tx_settled} /></div>
                    </div>

                    {detail.state === "CREATED" ? (
                      <button className="btn primary sm" onClick={() => finalizeVerdict(detail)} disabled={!canWrite || Boolean(busy)}>
                        {busy === "finalizeVerdict" ? "Fetching public decryption proofs…" : "Finalize policy verdict (KMS public decrypt)"}
                      </button>
                    ) : null}
                    {detail.state === "POLICY_CHECKED" ? (
                      <button className="btn primary sm" onClick={() => requestApproval(detail)} disabled={!canWrite || Boolean(busy)}>
                        {busy === "requestApproval" ? "Requesting on-chain…" : "Request 2-of-2 officer approval"}
                      </button>
                    ) : null}
                    {detail.state === "PENDING_APPROVAL" ? (
                      <div className="stack-2">
                        {detail.approval?.status === "approved" ? (
                          <button className="btn verified sm" onClick={() => settleBatch(detail)} disabled={!canWrite || Boolean(busy)}>
                            {busy === "settleBatch" ? "Settling on-chain…" : "Settle batch (confidential treasury release)"}
                          </button>
                        ) : (
                          <Notice tone="info">Awaiting approvals ({detail.approval?.approval_count ?? 0}/{detail.approval?.required_count ?? 2}). Approver wallets with on-chain VEIL_APPROVER role can decide in <a href="/live/approvals" style={{ color: "inherit", textDecoration: "underline" }}>Approvals</a>.</Notice>
                        )}
                      </div>
                    ) : null}
                    {detail.state === "POLICY_FAILED" ? <Notice tone="critical" title="Policy violated">Encrypted budget or cap check failed — settlement is impossible; the batch halted honestly.</Notice> : null}

                    <div>
                      <div className="field-label">Encrypted entries ({detail.entries.length})</div>
                      <table className="tbl">
                        <thead><tr><th>#</th><th>Contributor</th><th>Recipient</th><th>Ciphertext handle</th></tr></thead>
                        <tbody>
                          {detail.entries.map((e) => (
                            <tr key={e.idx}>
                              <td className="num">{e.idx}</td>
                              <td>{e.contributorName ?? "—"} <span style={{ color: "var(--text-faint)" }}>{e.team ? `· ${e.team}` : ""}</span></td>
                              <td className="mono" style={{ fontSize: 11 }}><a href={addressUrl(e.recipient) ?? "#"} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>{shortHex(e.recipient, 8, 6)}</a></td>
                              <td className="mono" style={{ fontSize: 10.5 }}>{shortHex(e.amountHandle, 10, 6)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }} className="stack-3">
                      <div className="field-label">Authorized disclosure (aggregate only)</div>
                      <div className="grid grid2b">
                        <Field label="Grantee wallet"><input className="input mono" value={grantee} onChange={(e) => setGrantee(e.target.value)} placeholder="0x…" /></Field>
                        <Field label="Governance expiry (days)"><input className="input num" type="number" min={1} max={365} value={disclosureDays} onChange={(e) => setDisclosureDays(Number(e.target.value))} /></Field>
                      </div>
                      <div className="row-wrap" style={{ gap: 8 }}>
                        <button className="btn sm ghost" onClick={() => grantDisclosure(detail)} disabled={!canWrite || Boolean(busy)}>{busy === "grantDisclosure" ? "Granting ACL…" : "Grant ACL disclosure"}</button>
                        <button className="btn sm primary" onClick={() => decryptTotal(detail)} disabled={!l.isConnected || Boolean(busy)}>{busy === "decryptTotal" ? "Decrypting…" : "Attempt authorized decrypt (my wallet)"}</button>
                        <button className="btn sm danger" onClick={() => recordDeniedAttempt(detail)} disabled={!canWrite || Boolean(busy)}>{busy === "recordDenial" ? "Recording…" : "Record denied attempt"}</button>
                      </div>
                      {decryptedTotal && decryptedTotal.batchId === detail.chain_batch_id ? (
                        <Notice tone="success" title="Authorized aggregate disclosed">Revealed to your wallet only: <strong>{decryptedTotal.value}</strong></Notice>
                      ) : null}
                      {detail.disclosures.length > 0 ? (
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          ACL grants: {detail.disclosures.map((d) => `${shortHex(d.grantee_wallet, 6, 4)} (${d.status})`).join(" · ")}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </Card>
              ) : (
                <Card title="Batch detail"><Empty title="Select a batch" body="Choose a batch from the list or create a new encrypted batch." /></Card>
              )}
            </div>
          </div>
        </div>
      </OrgGate>
    </div>
  );
}
