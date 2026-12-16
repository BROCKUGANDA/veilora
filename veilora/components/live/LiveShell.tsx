"use client";
/* VEILORA live-mode application shell: chain/network status, SIWE wallet auth, org switcher, navigation. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useLive } from "@/lib/live/useLive";
import { shortHex } from "@/lib/live/chain";
import { Badge } from "@/components/ui";
import { VeilGlyph } from "@/components/Icons";

const NAV = [
  { href: "/live", label: "Overview" },
  { href: "/live/payroll", label: "Payroll" },
  { href: "/live/treasury", label: "Treasury" },
  { href: "/live/approvals", label: "Approvals" },
  { href: "/live/grants", label: "Grants" },
  { href: "/live/evidence", label: "Evidence" },
  { href: "/live/organization", label: "Organization" },
  { href: "/live/developer", label: "Developer" },
];

export function LiveShell({ children }: { children: ReactNode }) {
  const l = useLive();
  const pathname = usePathname();

  return (
    <div style={{ minHeight: "100dvh", background: "var(--bg-void, #08090d)", color: "var(--text-primary, #d6d9e5)" }}>
      {!l.live ? (
        <div role="status" style={{ background: "rgba(245, 158, 11, 0.12)", borderBottom: "1px solid var(--border-warning, rgba(245,158,11,0.35))", padding: "10px 20px", fontSize: 12.5, color: "var(--warning, #f59e0b)" }}>
          <strong>Live mode is not activated.</strong>{" "}
          {l.deployed
            ? "Set NEXT_PUBLIC_VEILORA_MODE=live to enable on-chain writes."
            : "The contract deployment manifest (contracts/deployments/bscTestnet.json) is still undeployed. Read-only preview: wallet connection and SIWE sign-in work against the API, but writes are disabled until contracts are deployed and the manifest is updated."}
        </div>
      ) : null}

      <header style={{ borderBottom: "1px solid var(--border, rgba(255,255,255,0.08))", padding: "12px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <Link href="/live" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", color: "inherit" }}>
          <VeilGlyph size={22} />
          <span style={{ fontWeight: 700, letterSpacing: "0.08em", fontSize: 13 }}>VEILORA</span>
          <Badge variant={l.live ? "verified" : "warning"}>{l.live ? "LIVE · BSC TESTNET 97" : "LIVE PREVIEW"}</Badge>
        </Link>

        <nav aria-label="Live workspace" style={{ display: "flex", gap: 4, flexWrap: "wrap", flex: 1 }}>
          {NAV.map((n) => {
            const active = n.href === "/live" ? pathname === "/live" : pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                style={{
                  padding: "6px 10px", borderRadius: 8, fontSize: 12.5, textDecoration: "none",
                  color: active ? "var(--text-primary, #fff)" : "var(--text-muted, #777c91)",
                  background: active ? "rgba(139,92,246,0.16)" : "transparent",
                  border: active ? "1px solid var(--border-accent, rgba(139,92,246,0.4))" : "1px solid transparent",
                }}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {!l.isConnected ? (
            <button className="btn sm primary" onClick={l.connectWallet} disabled={l.busy}>Connect wallet</button>
          ) : (
            <>
              <span className="mono" style={{ fontSize: 11.5 }} title={l.address}>{shortHex(l.address, 6, 4)}</span>
              {!l.isCorrectChain ? (
                <button className="btn sm danger" onClick={l.switchChain}>Switch to BSC testnet</button>
              ) : null}
              {!l.session?.wallet ? (
                <button className="btn sm primary" onClick={l.signIn} disabled={l.busy || !l.isCorrectChain}>
                  {l.busy ? "Signing…" : "Sign in with Ethereum"}
                </button>
              ) : (
                <>
                  {l.session.organizations.length > 0 ? (
                    <select
                      className="select"
                      aria-label="Active organization"
                      style={{ width: "auto", maxWidth: 190, fontSize: 12 }}
                      value={l.activeOrg?.id ?? ""}
                      onChange={(e) => { void l.selectOrg(e.target.value); }}
                    >
                      {l.session.organizations.map((o) => (
                        <option key={o.id} value={o.id}>{o.name} · {o.role}</option>
                      ))}
                    </select>
                  ) : <Badge variant="default">No organization</Badge>}
                  <button className="btn sm ghost" onClick={l.signOut} disabled={l.busy}>Sign out</button>
                </>
              )}
            </>
          )}
        </div>
      </header>

      {l.error ? (
        <div role="alert" style={{ padding: "8px 20px", fontSize: 12, color: "var(--critical, #f87171)", borderBottom: "1px solid var(--border, rgba(255,255,255,0.08))" }}>
          {l.error}{" "}
          <button className="btn sm ghost" onClick={l.clearError}>Dismiss</button>
        </div>
      ) : null}

      <main style={{ padding: "22px 20px", maxWidth: 1240, margin: "0 auto" }}>{children}</main>

      <footer style={{ padding: "16px 20px", fontSize: 11, color: "var(--text-faint, #555a6e)", borderTop: "1px solid var(--border, rgba(255,255,255,0.06))", display: "flex", gap: 16, flexWrap: "wrap" }}>
        <span>VEILORA live mode · BNB Smart Chain testnet (chainId 97) · Zama Protocol FHEVM</span>
        <Link href="/" style={{ color: "inherit" }}>Sandbox demo</Link>
        <Link href="/developer" style={{ color: "inherit" }}>Sandbox developer docs</Link>
      </footer>
    </div>
  );
}
