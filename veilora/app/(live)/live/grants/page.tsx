"use client";
/* Live confidential grants: encrypted program ceiling, sealed allocation, homomorphic ceiling verdict, approval-gated disbursement. */
import { useCallback, useEffect, useState } from "react";
import { useLive } from "@/lib/live/useLive";
import {
  liveApi,
  type LiveGrantAllocation,
  type LiveGrantProgram,
} from "@/lib/live/api";
import { isValidAddress, labelHash, shortHex, usdToUnits } from "@/lib/live/chain";
import { Badge, Card, Empty, Field, PageHead } from "@/components/ui";
import { Notice, OrgGate, TxLink } from "@/components/live/LiveBits";

const STATE_TONE: Record<string, "warning" | "verified" | "critical" | "default" | "info"> = {
  PENDING_APPROVAL: "warning", APPROVED: "verified", REJECTED: "critical", DISBURSED: "verified",
};

export default function LiveGrantsPage() {
  const l = useLive();
  const orgId = l.activeOrg?.id ?? "";
  const sessionWallet = l.session?.wallet ?? null;

  const [programs, setPrograms] = useState<LiveGrantProgram[]>([]);
  const [allocations, setAllocations] = useState<LiveGrantAllocation[]>([]);
  const [programForm, setProgramForm] = useState({ label: "climate_fund", policyId: "veil_policy", policyVersion: "v1", ceilingUsd: 100000 });
  const [grantForm, setGrantForm] = useState({ programId: "", recipient: "", amountUsd: 5000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!orgId || !sessionWallet) return;
    setLoading(true);
    try {
      const q = `orgId=${encodeURIComponent(orgId)}`;
      const [p, a] = await Promise.all([
        liveApi<{ programs: LiveGrantProgram[] }>(`/api/v1/grants/programs?${q}`),
        liveApi<{ allocations: LiveGrantAllocation[] }>(`/api/v1/grants/allocations?${q}`),
      ]);
      setPrograms(p.programs);
      setAllocations(a.allocations);
      setGrantForm((prev) => ({ ...prev, programId: prev.programId || p.programs[0]?.chain_program_id || "" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load grants");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionWallet]);

  useEffect(() => { void load(); }, [load]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setError(null); setOk(null);
    if (!l.canTransact) {
      setError("Live writes require a connected wallet on BSC testnet (97), matching SIWE session, active organization, deployed manifest and NEXT_PUBLIC_VEILORA_MODE=live.");
      return;
    }
    setBusy(label);
    try {
      const msg = await fn();
      if (msg) setOk(msg);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(m.length > 400 ? `${m.slice(0, 400)}…` : m);
    } finally {
      setBusy(null);
    }
  };

  const createProgram = () => run("createProgram", async () => {
    if (programForm.label.trim().length < 2) throw new Error("Program label is required.");
    if (!(programForm.ceilingUsd > 0)) throw new Error("Ceiling must be positive.");
    const programId = labelHash(programForm.label.trim());
    const pId = labelHash(programForm.policyId);
    const vId = labelHash(programForm.policyVersion);
    const pv = await l.readContract<readonly [boolean, boolean, string, bigint]>("VeilPolicyEngine", "getPolicyVersion", [orgId, pId, vId]);
    if (!pv[0]) await l.writeContract("VeilPolicyEngine", "registerPolicyVersion", [orgId, pId, vId, labelHash("veil-grant-rules-v1")]);
    const enc = await l.encrypt("VeilGrantManager", [{ type: "euint64", value: usdToUnits(programForm.ceilingUsd) }]);
    const tx = await l.writeContract("VeilGrantManager", "createProgram", [orgId, programId, pId, vId, enc.encryptedValues[0], enc.inputProof]);
    await liveApi("/api/v1/grants/programs", { json: { orgId, txHash: tx } });
    await load();
    return `Grant program created on-chain with encrypted ceiling: ${tx}`;
  });

  const requestGrant = () => run("requestGrant", async () => {
    if (!grantForm.programId) throw new Error("Select a grant program.");
    if (!isValidAddress(grantForm.recipient)) throw new Error("Enter a valid recipient wallet.");
    if (!(grantForm.amountUsd > 0)) throw new Error("Allocation amount must be positive.");
    const enc = await l.encrypt("VeilGrantManager", [{ type: "euint64", value: usdToUnits(grantForm.amountUsd) }]);
    const tx = await l.writeContract("VeilGrantManager", "requestGrant", [
      orgId, grantForm.programId as `0x${string}`, grantForm.recipient.trim() as `0x${string}`, enc.encryptedValues[0], enc.inputProof,
    ]);
    await liveApi<LiveGrantAllocation>("/api/v1/grants/allocations", { json: { orgId, txHash: tx } });
    await load();
    return `Sealed grant allocation requested on-chain (2-of-2 approval created): ${tx}`;
  });

  const finalizeVerdict = (a: LiveGrantAllocation) => run("verdict", async () => {
    if (!a.within_ceiling_handle) throw new Error("Allocation has no ceiling handle.");
    const res = await l.decryptPublic([a.within_ceiling_handle as `0x${string}`]);
    const tx = await l.writeContract("VeilGrantManager", "finalizeCeilingVerdict", [BigInt(a.chain_grant_id), res.abiEncodedClearValues, res.decryptionProof]);
    await liveApi(`/api/v1/grants/allocations/${a.chain_grant_id}/verdict`, { json: { orgId, txHash: tx } });
    await load();
    return `Encrypted ceiling verdict finalized with KMS proof: ${tx}`;
  });

  const disburse = (a: LiveGrantAllocation) => run("disburse", async () => {
    const tx = await l.writeContract("VeilGrantManager", "disburseGrant", [BigInt(a.chain_grant_id)]);
    await liveApi(`/api/v1/grants/allocations/${a.chain_grant_id}/execution`, { json: { orgId, txHash: tx } });
    await load();
    return `Grant #${a.chain_grant_id} disbursed confidentially from the treasury: ${tx}`;
  });

  return (
    <div className="page">
      <PageHead
        title="Confidential Grants — Live"
        sub="Sealed allocations compared homomorphically against an encrypted program ceiling, approved 2-of-2 on-chain, then disbursed from the confidential treasury."
        badge={<Badge variant={l.live ? "fhe" : "warning"}>{l.live ? "FHE · LIVE" : "PREVIEW"}</Badge>}
        actions={<button className="btn sm ghost" onClick={() => { void load(); }} disabled={loading || Boolean(busy)}>{loading ? "Refreshing…" : "Refresh"}</button>}
      />

      <OrgGate>
        <div className="stack-4 mt-4">
          {!l.deployed ? <Notice tone="warning" title="Manifest undeployed">Grant writes are disabled until contracts are deployed and the manifest is updated.</Notice> : null}
          {error ? <Notice tone="critical" title="Grants error">{error}</Notice> : null}
          {ok ? <Notice tone="success" title="Confirmed">{ok}</Notice> : null}
          {busy ? <Notice tone="info" title="Working">{busy} — confirm in your wallet if prompted…</Notice> : null}

          <div className="grid grid-side" style={{ alignItems: "start" }}>
            <div className="stack-4">
              <Card title="1 · Create grant program" subtitle="createProgram(encryptedCeiling) enforces an active policy version">
                <div className="grid grid2b">
                  <Field label="Program label (hashed to bytes32)"><input className="input mono" value={programForm.label} onChange={(e) => setProgramForm({ ...programForm, label: e.target.value })} /></Field>
                  <Field label="Ceiling (USD)"><input className="input num" type="number" value={programForm.ceilingUsd} onChange={(e) => setProgramForm({ ...programForm, ceilingUsd: Number(e.target.value) })} /></Field>
                  <Field label="Policy id"><input className="input mono" value={programForm.policyId} onChange={(e) => setProgramForm({ ...programForm, policyId: e.target.value })} /></Field>
                  <Field label="Policy version"><input className="input mono" value={programForm.policyVersion} onChange={(e) => setProgramForm({ ...programForm, policyVersion: e.target.value })} /></Field>
                </div>
                <button className="btn sm primary mt-3" onClick={createProgram} disabled={!l.canTransact || Boolean(busy)}>{busy === "createProgram" ? "Encrypting & creating…" : "Encrypt ceiling & create program"}</button>
                <div className="mt-3 stack-2">
                  {programs.length === 0 ? <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No programs yet.</div> : programs.map((p) => (
                    <div key={p.id} className="spread" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", fontSize: 12 }}>
                      <span className="mono" style={{ fontSize: 11 }}>{shortHex(p.chain_program_id, 14, 10)}</span>
                      <TxLink hash={p.tx_hash} />
                    </div>
                  ))}
                </div>
              </Card>

              <Card title="2 · Request sealed allocation" subtitle="requestGrant(encryptedAllocation) creates a 2-of-2 on-chain approval request and a publicly decryptable ceiling verdict">
                <div className="grid grid2b">
                  <Field label="Program">
                    <select className="select" value={grantForm.programId} onChange={(e) => setGrantForm({ ...grantForm, programId: e.target.value })}>
                      <option value="">Select program…</option>
                      {programs.map((p) => <option key={p.id} value={p.chain_program_id}>{shortHex(p.chain_program_id, 10, 6)}</option>)}
                    </select>
                  </Field>
                  <Field label="Recipient wallet"><input className="input mono" value={grantForm.recipient} onChange={(e) => setGrantForm({ ...grantForm, recipient: e.target.value })} placeholder="0x…" /></Field>
                  <Field label="Requested allocation (USD)"><input className="input num" type="number" value={grantForm.amountUsd} onChange={(e) => setGrantForm({ ...grantForm, amountUsd: Number(e.target.value) })} /></Field>
                </div>
                <button className="btn sm primary mt-3" onClick={requestGrant} disabled={!l.canTransact || Boolean(busy) || !grantForm.programId}>{busy === "requestGrant" ? "Encrypting & requesting…" : "Encrypt allocation & request grant"}</button>
              </Card>
            </div>

            <div className="stack-4">
              <Card title="Grant allocations" subtitle="Server-verified state from GrantRequested / GrantVerdictFinalized / GrantDisbursed events">
                {allocations.length === 0 ? <Empty title="No allocations yet" body="Create a program and request a sealed allocation." /> : allocations.map((a) => (
                  <div key={a.id} className="stack-3" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", marginBottom: 10 }}>
                    <div className="spread">
                      <strong style={{ fontSize: 13 }}>Grant #{a.chain_grant_id}</strong>
                      <Badge variant={STATE_TONE[a.state] ?? "default"}>{a.state.replace(/_/g, " ")}</Badge>
                    </div>
                    <div className="kv" style={{ gridTemplateColumns: "130px 1fr", fontSize: 11.5 }}>
                      <div className="k">Recipient</div><div className="v mono">{shortHex(a.recipient, 10, 6)}</div>
                      <div className="k">Approval request</div><div className="v">{a.approval_request_id ? `#${a.approval_request_id}` : "—"}</div>
                      <div className="k">Ceiling verdict</div><div className="v">{a.ceiling_passed === null ? "not finalized" : a.ceiling_passed === 1 ? "WITHIN CEILING" : "EXCEEDS CEILING"}</div>
                      <div className="k">Allocation handle</div><div className="v mono" style={{ fontSize: 10.5 }}>{shortHex(a.allocation_handle, 12, 8)}</div>
                      <div className="k">Requested tx</div><div className="v"><TxLink hash={a.tx_requested} /></div>
                      <div className="k">Verdict tx</div><div className="v"><TxLink hash={a.tx_verdict} /></div>
                      <div className="k">Disbursed tx</div><div className="v"><TxLink hash={a.tx_disbursed} /></div>
                    </div>
                    <div className="row-wrap" style={{ gap: 8 }}>
                      {a.state === "PENDING_APPROVAL" && a.ceiling_passed === null ? (
                        <button className="btn sm primary" onClick={() => finalizeVerdict(a)} disabled={!l.canTransact || Boolean(busy)}>{busy === "verdict" ? "Proving…" : "Finalize ceiling verdict"}</button>
                      ) : null}
                      {a.state === "APPROVED" ? (
                        <button className="btn sm verified" onClick={() => disburse(a)} disabled={!l.canTransact || Boolean(busy)}>{busy === "disburse" ? "Disbursing…" : "Disburse grant (requires 2-of-2 approval)"}</button>
                      ) : null}
                      {a.state === "REJECTED" ? <Notice tone="critical">Ceiling verdict rejected the allocation — nothing was disbursed.</Notice> : null}
                      {a.state === "PENDING_APPROVAL" && a.ceiling_passed === 1 ? <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Awaiting 2-of-2 approvals in Approvals, then the controller can disburse.</div> : null}
                    </div>
                  </div>
                ))}
              </Card>
            </div>
          </div>
        </div>
      </OrgGate>
    </div>
  );
}
