"use client";
/* The upgrade gate — shown when the 7-day trial ends. Design rules:
   be direct, never threatening; make the value obvious; make paying easy
   (card or on-chain); offer the demo escape hatch (restore trial). */

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth, TRIAL_DAYS } from "@/lib/auth";
import { CheckoutModal, CycleToggle, PricingGrid } from "@/components/Pricing";
import { Badge } from "@/components/ui";
import { VeilGlyph, IconLock, IconClock, IconCheck, IconZap } from "@/components/Icons";

function UpgradeInner() {
  const auth = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/command";
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [checkoutFor, setCheckoutFor] = useState<import("@/lib/auth").PlanId | null>(null);

  useEffect(() => {
    if (auth.hydrated && !auth.session) router.replace("/signin");
    if (auth.hydrated && auth.session && auth.planState !== "expired") router.replace(next);
  }, [auth.hydrated, auth.session, auth.planState, next, router]);

  if (!auth.hydrated || !auth.session) return <div className="gate-page" />;

  return (
    <div className="gate-page bg-blueprint">
      <div className="gate-card">
        <div className="gate-brand">
          <VeilGlyph size={30} /> <span className="auth-brand-name">VEILORA</span>
        </div>

        <div className="gate-head">
          <div className="gate-lock"><IconLock size={26} /></div>
          <h1>Your trial has ended</h1>
          <p>
            The {TRIAL_DAYS}-day trial of the full platform ran out. Everything you built — batches,
            approvals, evidence — is safely preserved. Pick a plan to reopen the workspace, or restore
            the demo trial to keep exploring for free.
          </p>
          <div className="gate-meta">
            <span className="gate-chip"><IconClock size={13} /> Trial period finished</span>
            <span className="gate-chip ok"><IconCheck size={13} /> Workspace data preserved</span>
            <span className="gate-chip"><Badge variant="sim">demo billing</Badge></span>
          </div>
        </div>

        <div className="gate-actions">
          <button className="btn ghost sm" onClick={() => { auth.restoreTrial(); router.replace(next); }}>
            <IconZap size={13} /> Restore demo trial
          </button>
          <Link href="/signin" className="btn ghost sm" style={{ textDecoration: "none" }} onClick={() => auth.signOut()}>
            Use a different account
          </Link>
        </div>

        <div className="gate-plans">
          <div className="row spread" style={{ margin: "0 0 14px" }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Choose your plan</h2>
            <CycleToggle cycle={cycle} onChange={setCycle} />
          </div>
          <PricingGrid cycle={cycle} onChoose={(p) => setCheckoutFor(p)} compact />
        </div>

        <p className="gate-legal">
          Payments are simulated in this sandbox and badged SIMULATION — production wires real Stripe
          Checkout and BNB Smart Chain wallet payments. Subscribing now unlocks the workspace instantly.
        </p>
      </div>

      <CheckoutModal
        planId={checkoutFor}
        cycle={cycle}
        open={checkoutFor !== null}
        onClose={() => setCheckoutFor(null)}
        onDone={() => { setCheckoutFor(null); router.replace(next); }}
      />
    </div>
  );
}

export default function UpgradePage() {
  return (
    <Suspense fallback={<div className="gate-page" />}>
      <UpgradeInner />
    </Suspense>
  );
}
