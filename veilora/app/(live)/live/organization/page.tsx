"use client";
/* Live organization administration: on-chain role grants verified by event logs, emergency pause, and member roster. */
import { useCallback, useEffect, useState } from "react";
import { useLive } from "@/lib/live/useLive";
import { liveApi, type LiveMember } from "@/lib/live/api";
import { isValidAddress, shortHex } from "@/lib/live/chain";
import { ONCHAIN_ROLE_BY_ROLE } from "@/lib/chain/roles";
import { ALL_ROLES, type Role } from "@/lib/types";
import { Badge, Card, Empty, Field, PageHead } from "@/components/ui";
import { Notice, OrgGate, TxLink } from "@/components/live/LiveBits";

type OrgChain = { owner: string; name: string; kind: string; paused: boolean; exists: boolean };

export default function LiveOrganizationPage() {
  const l = useLive();
  const orgId = l.activeOrg?.id ?? "";
  const sessionWallet = l.session?.wallet ?? null;

  const [members, setMembers] = useState<LiveMember[]>([]);
  const [chainOrg, setChainOrg] = useState<OrgChain | null>(null);
  const [form, setForm] = useState({ displayName: "", wallet: "", role: "Approver" as Role });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!orgId || !sessionWallet) return;
    setLoading(true);
    try {
      const res = await liveApi<{ members: LiveMember[] }>(`/api/v1/organizations/${encodeURIComponent(orgId)}/members`);
      setMembers(res.members);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load members");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionWallet]);

  const loadChain = useCallback(async () => {
    if (!orgId || !l.deployed) { setChainOrg(null); return; }
    try {
      const res = await l.readContract<readonly [string, string, string, boolean, boolean]>("VeilOrganizationRegistry", "getOrg", [orgId]);
      setChainOrg({ owner: String(res[0]), name: String(res[1]), kind: String(res[2]), paused: Boolean(res[3]), exists: Boolean(res[4]) });
    } catch {
      setChainOrg(null);
    }
  }, [orgId, l.deployed, l.readContract]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadChain(); }, [loadChain]);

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

  const addMember = () => run("addMember", async () => {
    if (!isValidAddress(form.wallet)) throw new Error("Enter a valid member wallet address.");
    if (form.displayName.trim().length < 2) throw new Error("Display name must be at least 2 characters.");
    const wallet = form.wallet.trim().toLowerCase();
    const onchain = ONCHAIN_ROLE_BY_ROLE[form.role];
    let txHash: string | undefined;
    if (onchain) {
      txHash = await l.writeContract("VeilOrganizationRegistry", "grantRole", [orgId, onchain.hash, wallet as `0x${string}`]);
    }
    await liveApi(`/api/v1/organizations/${encodeURIComponent(orgId)}/members`, {
      json: { wallet, role: form.role, displayName: form.displayName.trim(), ...(txHash ? { txHash } : {}) },
    });
    setForm({ displayName: "", wallet: "", role: "Approver" });
    await load();
    await loadChain();
    return txHash
      ? `Role ${form.role} granted on-chain and member added: ${txHash}`
      : `Member added with application-level role ${form.role} (no on-chain role hash for this role).`;
  });

  const setPaused = (paused: boolean) => run("pause", async () => {
    const tx = await l.writeContract("VeilOrganizationRegistry", "setPaused", [orgId, paused]);
    await liveApi(`/api/v1/organizations/${encodeURIComponent(orgId)}/pause`, { json: { txHash: tx, paused } });
    await loadChain();
    return paused ? `Organization paused on-chain — financial contracts now revert with OrgInactive: ${tx}` : `Organization pause lifted on-chain: ${tx}`;
  });

  return (
    <div className="page">
      <PageHead
        title="Organization — Live"
        sub="On-chain ownership and roles (VeilOrganizationRegistry) are separate from the server membership record; privileged roles must be granted on-chain before contracts will accept them."
        badge={<Badge variant={l.live ? "verified" : "warning"}>{l.live ? "ON-CHAIN" : "PREVIEW"}</Badge>}
        actions={<button className="btn sm ghost" onClick={() => { void load(); void loadChain(); }} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>}
      />

      <OrgGate>
        <div className="stack-4 mt-4">
          {!l.deployed ? <Notice tone="warning" title="Manifest undeployed">On-chain role grants and pause controls are disabled until the deployment manifest exists.</Notice> : null}
          {error ? <Notice tone="critical" title="Organization error">{error}</Notice> : null}
          {ok ? <Notice tone="success" title="Confirmed">{ok}</Notice> : null}
          {busy ? <Notice tone="info" title="Working">{busy} — confirm in your wallet if prompted…</Notice> : null}

          <div className="grid grid-side" style={{ alignItems: "start" }}>
            <div className="stack-4">
              <Card title="On-chain organization" subtitle="VeilOrganizationRegistry.getOrg(orgId)">
                {chainOrg?.exists ? (
                  <div className="kv" style={{ gridTemplateColumns: "130px 1fr", fontSize: 12 }}>
                    <div className="k">Org id</div><div className="v mono" style={{ fontSize: 10.5, wordBreak: "break-all" }}>{orgId}</div>
                    <div className="k">Name</div><div className="v" style={{ fontWeight: 700 }}>{chainOrg.name}</div>
                    <div className="k">Owner</div><div className="v mono" style={{ fontSize: 11 }}>{shortHex(chainOrg.owner, 10, 6)}</div>
                    <div className="k">Paused</div><div className="v"><Badge variant={chainOrg.paused ? "critical" : "verified"}>{chainOrg.paused ? "PAUSED" : "ACTIVE"}</Badge></div>
                    <div className="k">Session role</div><div className="v"><Badge variant="default">{l.activeOrg?.role ?? "—"}</Badge></div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{l.deployed ? "Could not read organization from chain." : "On-chain state unavailable until deployment."}</div>
                )}
                <div className="row-wrap mt-3" style={{ gap: 8 }}>
                  <button className="btn sm danger" onClick={() => setPaused(true)} disabled={!l.canTransact || Boolean(busy) || !chainOrg?.exists || chainOrg.paused}>{busy === "pause" ? "Pausing…" : "Engage emergency pause"}</button>
                  <button className="btn sm verified" onClick={() => setPaused(false)} disabled={!l.canTransact || Boolean(busy) || !chainOrg?.exists || !chainOrg.paused}>{busy === "pause" ? "Resuming…" : "Lift pause"}</button>
                </div>
              </Card>

              <Card title="Member roster" subtitle="Server membership records used for API authorization (RBAC)">
                {members.length === 0 ? <Empty title="No members loaded" body="Members appear after organization registration." /> : (
                  <div style={{ overflowX: "auto" }}>
                    <table className="tbl">
                      <thead><tr><th>Name</th><th>Wallet</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead>
                      <tbody>
                        {members.map((m) => (
                          <tr key={m.id}>
                            <td style={{ fontWeight: 600 }}>{m.display_name ?? "—"}</td>
                            <td className="mono" style={{ fontSize: 11 }}>{shortHex(m.wallet, 10, 6)}</td>
                            <td><Badge variant="default">{m.role}</Badge></td>
                            <td><Badge variant={m.status === "active" ? "verified" : "warning"}>{m.status}</Badge></td>
                            <td style={{ fontSize: 11.5 }}>{new Date(m.created_at).toLocaleDateString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>

            <div className="stack-4">
              <Card title="Grant role & add member" subtitle="Roles with an on-chain hash require a VeilOrganizationRegistry.grantRole transaction (owner only)">
                <div className="stack-3">
                  <Field label="Display name"><input className="input" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="Sofia Alvarez" /></Field>
                  <Field label="Wallet address"><input className="input mono" value={form.wallet} onChange={(e) => setForm({ ...form, wallet: e.target.value })} placeholder="0x…" /></Field>
                  <Field label="Role">
                    <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                      {ALL_ROLES.filter((r) => r !== "Organization owner").map((r) => (
                        <option key={r} value={r}>{r}{ONCHAIN_ROLE_BY_ROLE[r] ? " · on-chain grant" : " · app only"}</option>
                      ))}
                    </select>
                  </Field>
                  <button className="btn sm primary" onClick={addMember} disabled={!l.canTransact || Boolean(busy)}>{busy === "addMember" ? "Granting & adding…" : "Grant role & add member"}</button>
                  <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
                    On-chain roles: Financial controller, Payroll administrator, Approver, Auditor, Emergency security administrator. Server RBAC still enforces module access for every API call.
                  </div>
                </div>
              </Card>

              <Notice tone="info" title="Deployment ownership">
                The organization owner is the wallet that called registerOrganization. Role grants and pause are onlyOwner on-chain and owner-only in server RBAC.
              </Notice>
            </div>
          </div>
        </div>
      </OrgGate>
    </div>
  );
}
