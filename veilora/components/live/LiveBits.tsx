"use client";
/* Shared live-mode UI helpers: transaction links, notices and an onboarding/org gate. */
import type { ReactNode } from "react";
import Link from "next/link";
import { useLive } from "@/lib/live/useLive";
import { shortHex, txUrl } from "@/lib/live/chain";

export function TxLink({ hash, label }: { hash: string | null | undefined; label?: string }) {
  const url = txUrl(hash);
  if (!hash) return <span style={{ color: "var(--text-faint)" }}>—</span>;
  if (!url) return <span className="mono" style={{ fontSize: 11 }}>{shortHex(hash, 12, 8)}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 11.5, color: "var(--iris, #b9a0ff)", textDecoration: "underline" }}>
      {label ?? shortHex(hash, 12, 8)}
    </a>
  );
}

export function Notice({ tone = "info", title, children }: { tone?: "info" | "warning" | "critical" | "success"; title?: string; children: ReactNode }) {
  const color = tone === "critical" ? "var(--critical, #f87171)" : tone === "warning" ? "var(--warning, #f59e0b)" : tone === "success" ? "var(--verified, #40d9b1)" : "var(--iris, #b9a0ff)";
  return (
    <div role={tone === "critical" ? "alert" : "status"} style={{ border: `1px solid ${color}44`, background: `${color}12`, borderRadius: 10, padding: "10px 14px", fontSize: 12.5, color: "var(--text-secondary, #a2a7b8)" }}>
      {title ? <strong style={{ color, display: "block", marginBottom: 2 }}>{title}</strong> : null}
      {children}
    </div>
  );
}

/** Renders children when wallet + SIWE session + active organization exist; otherwise explains the next step. */
export function OrgGate({ children }: { children: ReactNode }) {
  const l = useLive();
  if (!l.hydrated) {
    return <div className="skeleton" style={{ height: 120, borderRadius: 12 }} aria-label="Loading session" />;
  }
  if (!l.isConnected) {
    return (
      <Notice tone="warning" title="Connect your wallet">
        Use the <strong>Connect wallet</strong> button above, then sign in with Ethereum (chainId 97) and create or select an organization on the <Link href="/live">Overview</Link> page.
      </Notice>
    );
  }
  if (!l.session?.wallet) {
    return (
      <Notice tone="warning" title="Sign in with Ethereum">
        Your wallet is connected but not authenticated. Click <strong>Sign in with Ethereum</strong> above to create a server session.
      </Notice>
    );
  }
  if (!l.walletMatchesSession) {
    return (
      <Notice tone="warning" title="Wallet mismatch">
        The connected wallet ({shortHex(l.address, 6, 4)}) does not match the SIWE session wallet ({shortHex(l.session.wallet, 6, 4)}). Switch accounts or sign in again.
      </Notice>
    );
  }
  if (!l.activeOrg) {
    return (
      <Notice tone="warning" title="No active organization">
        Create an organization on the <Link href="/live">Overview</Link> page to begin.
      </Notice>
    );
  }
  return <>{children}</>;
}
