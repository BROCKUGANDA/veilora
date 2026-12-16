"use client";
/* Live confidential treasury: encrypted budget funding, headroom verdict, ACL disclosure grants and user decryption. */
import { useCallback, useEffect, useState } from "react";
import { useLive } from "@/lib/live/useLive";
import { liveApi, type LiveDisclosure, type LiveTreasuryState } from "@/lib/live/api";
import { addressUrl, formatUnitsUsd, isValidAddress, labelHash, shortHex, usdToUnits } from "@/lib/live/chain";
import { Badge, Card, Empty, Field, PageHead } from "@/components/ui";
import { Notice, OrgGate, TxLink } from "@/components/live/LiveBits";

const ZERO_HANDLE = /^0x0+$/;

export default function LiveTreasuryPage() {
  const l = useLive();
  const orgId = l.activeOrg?.id ?? "";
  const sessionWallet = l.session?.wallet ?? null;

  const [treasury, setTreasury] = useState<LiveTreasuryState | null>(null);
  const [disclosures, setDisclosures] = useState<LiveDisclosure[]>([]);
  const [budgetForm, setBudgetForm] = useState({ policyId: "veil_policy", policyVersion: "v1", budgetUsd: 50000 });
  const [fundUsd, setFundUsd] = useState(1000);
  const [grantForm, setGrantForm] = useState({ grantee: "", days: 7, grantBudget: false });
  const [decrypted, setDecrypted] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!orgId || !sessionWallet || !l.deployed) return;
    setLoading(true);
    try {
      const q = `orgId=${encodeURIComponent(orgId)}`;
      const [t, d] = await Promise.all([
        liveApi<LiveTreasuryState>(`/api/v1/treasury/assets?${q}`),
        liveApi<{ disclosures: LiveDisclosure[] }>(`/api/v1/treasury/disclosures?${q}`),
      ]);
      setTreasury(t);
      setDisclosures(d.disclosures);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load treasury state");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionWallet, l.deployed]);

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

  const ensurePolicyVersion = async (policyId: string, policyVersion: string) => {
    const pId = labelHash(policyId);
    const vId = labelHash(policyVersion);
    const existing = await l.readContract<readonly [boolean, boolean, string, bigint]>("VeilPolicyEngine", "getPolicyVersion", [orgId, pId, vId]);
    if (!existing[0]) {
      await l.writeContract("VeilPolicyEngine", "registerPolicyVersion", [orgId, pId, vId, labelHash("veil-treasury-rules-v1")]);
    }
    return { pId, vId };
  };

  const registerPolicyAndSetBudget = () => run("setBudget", async () => {
    if (!(budgetForm.budgetUsd > 0)) throw new Error("Budget must be positive.");
    const { pId, vId } = await ensurePolicyVersion(budgetForm.policyId, budgetForm.policyVersion);
    const enc = await l.encrypt("VeilConfidentialTreasury", [{ type: "euint64", value: usdToUnits(budgetForm.budgetUsd) }]);
    const tx = await l.writeContract("VeilConfidentialTreasury", "setBudget", [orgId, pId, vId, enc.encryptedValues[0], enc.inputProof]);
    await load();
    return `Encrypted treasury budget set on-chain: ${tx}`;
  });

  const fundTreasury = () => run("fund", async () => {
    if (!(fundUsd > 0)) throw new Error("Funding amount must be positive.");
    const enc = await l.encrypt("VeilConfidentialTreasury", [{ type: "euint64", value: usdToUnits(fundUsd) }]);
    const tx = await l.writeContract("VeilConfidentialTreasury", "fund", [orgId, enc.encryptedValues[0], enc.inputProof]);
    await load();
    return `Treasury funded confidentially: ${tx}`;
  });

  const evaluateHeadroom = () => run("headroom", async () => {
    const pId = labelHash(budgetForm.policyId);
    const vId = labelHash(budgetForm.policyVersion);
    const tx = await l.writeContract("VeilConfidentialTreasury", "evaluateHeadroom", [orgId, pId, vId]);
    const handle = await l.readContract<string>("VeilConfidentialTreasury", "lastHeadroomHandleOf", [orgId]);
    if (!handle || ZERO_HANDLE.test(handle)) throw new Error(`Headroom evaluation submitted (${tx}) but no verdict handle is available yet — try again shortly.`);
    const res = await l.decryptPublic([handle as `0x${string}`]);
    const verifyTx = await l.writeContract("VeilConfidentialTreasury", "verifyHeadroom", [orgId, res.abiEncodedClearValues, res.decryptionProof]);
    await load();
    return `Encrypted headroom ≤ budget verdict verified with KMS proof: ${verifyTx}`;
  });

  const grantDisclosure = () => run("grantDisclosure", async () => {
    if (!isValidAddress(grantForm.grantee)) throw new Error("Enter a valid grantee wallet address.");
    const expiresAtSec = BigInt(Math.floor(Date.now() / 1000) + Math.max(1, grantForm.days) * 86400);
    const tx = await l.writeContract("VeilConfidentialTreasury", "grantDisclosure", [
      orgId, grantForm.grantee.trim() as `0x${string}`, expiresAtSec, grantForm.grantBudget,
    ]);
    await liveApi("/api/v1/treasury/disclosures", {
      json: { orgId, txHash: tx, grantee: grantForm.grantee.trim(), scope: grantForm.grantBudget ? "treasury_record_and_budget" : "treasury_record" },
    });
    await load();
    return `ACL disclosure granted on-chain to ${grantForm.grantee.trim()}: ${tx}`;
  });

  const revokeDisclosure = (d: LiveDisclosure) => run("revoke", async () => {
    await liveApi(`/api/v1/treasury/disclosures/${d.id}?orgId=${encodeURIComponent(orgId)}`, { method: "DELETE" });
    await load();
    return "Disclosure marked revoked in the governance ledger. On-chain ACL grants cannot be recalled retroactively — already-disclosed values remain known.";
  });

  const decryptRecord = () => run("decrypt", async () => {
    if (!treasury) throw new Error("Treasury state not loaded.");
    if (!treasury.recordHandle || ZERO_HANDLE.test(treasury.recordHandle)) throw new Error("Treasury record is not initialized yet — fund the treasury first.");
    const values = await l.decryptUser([{ encryptedValue: treasury.recordHandle as `0x${string}`, contractAddress: treasury.treasury as `0x${string}` }]);
    const raw = values[treasury.recordHandle as `0x${string}`] as bigint | undefined;
    setDecrypted(raw !== undefined ? formatUnitsUsd(BigInt(raw), 2) : "decrypted (non-numeric)");
    return "Authorized user decryption succeeded — record revealed to your wallet only.";
  });

  return (
    <div className="page">
      <PageHead
        title="Confidential Treasury — Live"
        sub="Encrypted treasury records, homomorphic headroom checks, and persistent ACL disclosure grants on BNB Smart Chain testnet."
        badge={<Badge variant={l.live ? "fhe" : "warning"}>{l.live ? "FHE · LIVE" : "PREVIEW"}</Badge>}
        actions={<button className="btn sm ghost" onClick={() => { void load(); }} disabled={loading || Boolean(busy)}>{loading ? "Refreshing…" : "Refresh"}</button>}
      />

      <OrgGate>
        <div className="stack-4 mt-4">
          {!l.deployed ? <Notice tone="warning" title="Manifest undeployed">Treasury reads and writes are disabled until contracts are deployed and contracts/deployments/bscTestnet.json lists them.</Notice> : null}
          {error ? <Notice tone="critical" title="Treasury error">{error}</Notice> : null}
          {ok ? <Notice tone="success" title="Confirmed">{ok}</Notice> : null}
          {busy ? <Notice tone="info" title="Working">{busy} — confirm in your wallet if prompted…</Notice> : null}

          <div className="grid grid-side" style={{ alignItems: "start" }}>
            <div className="stack-4">
              <Card title="On-chain treasury state" subtitle="Read from VeilConfidentialTreasury + VeilConfidentialToken">
                {treasury ? (
                  <div className="kv" style={{ gridTemplateColumns: "160px 1fr", fontSize: 12 }}>
                    <div className="k">Confidential token</div>
                    <div className="v mono" style={{ fontSize: 11 }}>
                      <a href={addressUrl(treasury.token.address) ?? "#"} target="_blank" rel="noreferrer" style={{ color: "var(--iris)" }}>{shortHex(treasury.token.address, 10, 6)}</a> · {treasury.token.symbol} ({treasury.token.decimals} decimals)
                    </div>
                    <div className="k">Treasury contract</div>
                    <div className="v mono" style={{ fontSize: 11 }}>{shortHex(treasury.treasury, 10, 6)}</div>
                    <div className="k">Record handle</div><div className="v mono" style={{ fontSize: 11, wordBreak: "break-all" }}>{treasury.recordHandle}</div>
                    <div className="k">Budget set</div><div className="v"><Badge variant={treasury.hasBudget ? "verified" : "warning"}>{treasury.hasBudget ? "yes" : "no"}</Badge></div>
                    <div className="k">Budget handle</div><div className="v mono" style={{ fontSize: 11, wordBreak: "break-all" }}>{treasury.budgetHandle}</div>
                    <div className="k">Headroom ≤ budget</div><div className="v">{treasury.lastHeadroomOk ? "VERIFIED TRUE" : "not verified / false"}</div>
                  </div>
                ) : <div className="skeleton" style={{ height: 140 }} />}
                <div className="row-wrap mt-3" style={{ gap: 8 }}>
                  <button className="btn sm primary" onClick={decryptRecord} disabled={!l.isConnected || !treasury || Boolean(busy) || !l.deployed}>
                    {busy === "decrypt" ? "Awaiting permit/decryption…" : "Decrypt treasury record (authorized wallet)"}
                  </button>
                  {decrypted ? <Badge variant="verified">Revealed: {decrypted}</Badge> : null}
                </div>
              </Card>

              <Card title="Encrypted budget & funding" subtitle="setBudget requires an active registered policy version; fund moves confidential vcUSD into the treasury">
                <div className="grid grid2b">
                  <Field label="Policy id"><input className="input mono" value={budgetForm.policyId} onChange={(e) => setBudgetForm({ ...budgetForm, policyId: e.target.value })} /></Field>
                  <Field label="Policy version"><input className="input mono" value={budgetForm.policyVersion} onChange={(e) => setBudgetForm({ ...budgetForm, policyVersion: e.target.value })} /></Field>
                  <Field label="Budget (USD)"><input className="input num" type="number" value={budgetForm.budgetUsd} onChange={(e) => setBudgetForm({ ...budgetForm, budgetUsd: Number(e.target.value) })} /></Field>
                  <Field label="Fund amount (USD)"><input className="input num" type="number" value={fundUsd} onChange={(e) => setFundUsd(Number(e.target.value))} /></Field>
                </div>
                <div className="row-wrap mt-3" style={{ gap: 8 }}>
                  <button className="btn sm primary" onClick={registerPolicyAndSetBudget} disabled={!l.canTransact || Boolean(busy)}>{busy === "setBudget" ? "Setting…" : "Register policy & set encrypted budget"}</button>
                  <button className="btn sm ghost" onClick={fundTreasury} disabled={!l.canTransact || Boolean(busy)}>{busy === "fund" ? "Funding…" : "Fund treasury (confidential transfer)"}</button>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 8 }}>
                  Funding debits your confidential vcUSD balance (requires prior mint). Zero balance is clamped to zero by the token contract and never revealed.
                </div>
              </Card>

              <Card title="Homomorphic headroom check" subtitle="evaluateHeadroom computes FHE.le(record, budget) → KMS-signed public decryption → verifyHeadroom">
                <button className="btn sm primary" onClick={evaluateHeadroom} disabled={!l.canTransact || Boolean(busy) || !treasury?.hasBudget}>
                  {busy === "headroom" ? "Evaluating & proving…" : "Evaluate encrypted headroom"}
                </button>
              </Card>
            </div>

            <div className="stack-4">
              <Card title="Disclosure ACL grants" subtitle="FHE.allow(record, grantee) is persistent on-chain; expiry is recorded governance metadata">
                <div className="grid grid2b">
                  <Field label="Grantee wallet"><input className="input mono" value={grantForm.grantee} onChange={(e) => setGrantForm({ ...grantForm, grantee: e.target.value })} placeholder="0x…" /></Field>
                  <Field label="Expiry (days)"><input className="input num" type="number" min={1} max={365} value={grantForm.days} onChange={(e) => setGrantForm({ ...grantForm, days: Number(e.target.value) })} /></Field>
                </div>
                <label className="row" style={{ gap: 8, fontSize: 12, marginTop: 8 }}>
                  <input type="checkbox" checked={grantForm.grantBudget} onChange={(e) => setGrantForm({ ...grantForm, grantBudget: e.target.checked })} />
                  Also grant decryption access to the encrypted budget handle
                </label>
                <button className="btn sm primary mt-3" onClick={grantDisclosure} disabled={!l.canTransact || Boolean(busy)}>{busy === "grantDisclosure" ? "Granting…" : "Grant on-chain disclosure"}</button>
                <div className="mt-3 stack-2">
                  {disclosures.length === 0 ? <Empty title="No disclosures" body="Grant an ACL disclosure to allow a specific wallet to user-decrypt the treasury record." /> : disclosures.map((d) => (
                    <div key={d.id} className="spread" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", fontSize: 12 }}>
                      <div>
                        <div className="mono" style={{ fontSize: 11 }}>{shortHex(d.grantee_wallet, 10, 6)}</div>
                        <div style={{ color: "var(--text-muted)", fontSize: 11 }}>{d.scope} · expires {d.expires_at ? new Date(d.expires_at).toLocaleDateString() : "—"} · <TxLink hash={d.tx_hash} /></div>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <Badge variant={d.status === "active" ? "verified" : "default"}>{d.status}</Badge>
                        {d.status === "active" ? <button className="btn sm danger" onClick={() => revokeDisclosure(d)} disabled={!l.canTransact || Boolean(busy)}>Revoke</button> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
              <Notice tone="info" title="Honest disclosure boundary">
                Revoking a disclosure stops future governance acceptance; cryptographic ACL grants are persistent on-chain and cannot erase information already decrypted. Absolute on-chain values remain visible (addresses, timestamps, gas).
              </Notice>
            </div>
          </div>
        </div>
      </OrgGate>
    </div>
  );
}
