"use client";
/* Live approvals: on-chain VeilApprovalManager.decide + server verification of DecisionRecorded events. */
import { useCallback, useEffect, useState } from "react";
import { useLive } from "@/lib/live/useLive";
import { liveApi, type LiveApproval } from "@/lib/live/api";
import { shortHex } from "@/lib/live/chain";
import { ONCHAIN_ROLE_BY_ROLE } from "@/lib/chain/roles";
import { Badge, Card, Empty, PageHead } from "@/components/ui";
import { Notice, OrgGate, TxLink } from "@/components/live/LiveBits";

const STATUS_TONE: Record<string, "warning" | "verified" | "critical" | "default" | "info"> = {
  pending: "warning", approved: "verified", rejected: "critical", expired: "default", none: "default",
};

export default function LiveApprovalsPage() {
  const l = useLive();
  const orgId = l.activeOrg?.id ?? "";
  const sessionWallet = l.session?.wallet ?? null;

  const [approvals, setApprovals] = useState<LiveApproval[]>([]);
  const [hasOnchainApproverRole, setHasOnchainApproverRole] = useState<boolean | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!orgId || !sessionWallet) return;
    setLoading(true);
    try {
      const res = await liveApi<{ approvals: LiveApproval[] }>(`/api/v1/approvals?orgId=${encodeURIComponent(orgId)}`);
      setApprovals(res.approvals);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load approvals");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionWallet]);

  const checkRole = useCallback(async () => {
    if (!orgId || !l.address || !l.deployed) { setHasOnchainApproverRole(null); return; }
    const role = ONCHAIN_ROLE_BY_ROLE.Approver;
    if (!role) return;
    try {
      const has = await l.readContract<boolean>("VeilOrganizationRegistry", "hasRole", [orgId, role.hash, l.address]);
      setHasOnchainApproverRole(has);
    } catch {
      setHasOnchainApproverRole(null);
    }
  }, [orgId, l.address, l.deployed, l.readContract]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void checkRole(); }, [checkRole]);

  const decide = async (a: LiveApproval, approve: boolean) => {
    setError(null); setOk(null);
    if (!l.canTransact) {
      setError("Live writes require a connected wallet on chain 97 with a matching SIWE session, active organization, deployed manifest and live mode.");
      return;
    }
    setBusyId(a.chain_request_id);
    try {
      const tx = await l.writeContract("VeilApprovalManager", "decide", [BigInt(a.chain_request_id), approve]);
      await liveApi(`/api/v1/approvals/${a.chain_request_id}/decisions`, { json: { orgId, txHash: tx } });
      await load();
      await checkRole();
      setOk(`Decision recorded on-chain for request #${a.chain_request_id}: ${tx}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Approval decision failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page">
      <PageHead
        title="Approvals — Live"
        sub="Every approval is an on-chain transaction by a wallet holding VEIL_APPROVER role. The server only records decisions after verifying the DecisionRecorded event."
        badge={<Badge variant={l.live ? "verified" : "warning"}>{l.live ? "ON-CHAIN" : "PREVIEW"}</Badge>}
        actions={<button className="btn sm ghost" onClick={() => { void load(); void checkRole(); }} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>}
      />

      <OrgGate>
        <div className="stack-4 mt-4">
          {error ? <Notice tone="critical" title="Approval error">{error}</Notice> : null}
          {ok ? <Notice tone="success" title="Confirmed">{ok}</Notice> : null}
          {!l.deployed ? <Notice tone="warning" title="Manifest undeployed">Decisions are disabled until contracts are deployed and the manifest is updated.</Notice> : null}
          {l.deployed ? (
            <Notice tone={hasOnchainApproverRole ? "success" : "warning"} title="On-chain approver role">
              {hasOnchainApproverRole === null
                ? "Connect your wallet to check whether it holds VEIL_APPROVER on VeilOrganizationRegistry."
                : hasOnchainApproverRole
                  ? `Wallet ${shortHex(l.address, 8, 6)} holds VEIL_APPROVER for this organization.`
                  : `Wallet ${shortHex(l.address, 8, 6)} does NOT hold VEIL_APPROVER on-chain. The contract will reject decide() until the owner grants the role in Organization.`}
            </Notice>
          ) : null}

          {approvals.length === 0 ? (
            <Card title="Approval queue"><Empty title="No approval requests" body="Create a confidential payroll batch and request approval to open a 2-of-2 on-chain request." /></Card>
          ) : (
            <div className="stack-4">
              {approvals.map((a) => {
                const myDecision = a.decisions?.find((d) => d.wallet.toLowerCase() === (l.address ?? "").toLowerCase());
                const pending = a.status === "pending";
                return (
                  <Card
                    key={a.chain_request_id}
                    title={`Request #${a.chain_request_id} · ${a.module}`}
                    subtitle={`${a.approval_count}/${a.required_count} approvals · expires ${a.expires_at ? new Date(a.expires_at).toLocaleString() : "—"}`}
                    actions={<Badge variant={STATUS_TONE[a.status] ?? "default"}>{a.status.toUpperCase()}</Badge>}
                  >
                    <div className="stack-3">
                      <div className="kv" style={{ gridTemplateColumns: "150px 1fr", fontSize: 12 }}>
                        <div className="k">Operation id</div><div className="v mono" style={{ fontSize: 11 }}>{shortHex(a.op_id, 14, 10)}</div>
                        <div className="k">Chain batch</div><div className="v num">{a.chain_batch_id ?? "—"}</div>
                        <div className="k">Request tx</div><div className="v"><TxLink hash={a.tx_hash} /></div>
                      </div>
                      {a.decisions && a.decisions.length > 0 ? (
                        <div className="stack-1" style={{ fontSize: 12 }}>
                          {a.decisions.map((d) => (
                            <div key={d.id} className="row" style={{ gap: 8 }}>
                              <Badge variant={d.decision === "approved" ? "verified" : "critical"}>{d.decision}</Badge>
                              <span className="mono" style={{ fontSize: 11 }}>{shortHex(d.wallet, 8, 6)}</span>
                              <TxLink hash={d.tx_hash} />
                            </div>
                          ))}
                        </div>
                      ) : null}
                      {pending ? (
                        <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
                          {myDecision ? (
                            <Badge variant="info">Your wallet already decided: {myDecision.decision}</Badge>
                          ) : (
                            <>
                              <button className="btn sm verified" onClick={() => decide(a, true)} disabled={!l.canTransact || busyId !== null}>
                                {busyId === a.chain_request_id ? "Confirming…" : "Approve on-chain"}
                              </button>
                              <button className="btn sm danger" onClick={() => decide(a, false)} disabled={!l.canTransact || busyId !== null}>Reject on-chain</button>
                            </>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </OrgGate>
    </div>
  );
}
