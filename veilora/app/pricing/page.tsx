"use client";
/* VEILORA pricing — public page. Card (Stripe test-mode target) and on-chain
   (BNB Smart Chain testnet target) checkout are simulated per the sandbox
   honesty contract. Signing in first is recommended but not required: a
   subscription paid before account creation is preserved through sign-up. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth, type PlanId } from "@/lib/auth";
import { CheckoutModal, CycleToggle, PricingGrid } from "@/components/Pricing";
import { Badge } from "@/components/ui";
import { VeilGlyph, IconShield, IconEyeOff, IconProof } from "@/components/Icons";

export default function PricingPage() {
  const auth = useAuth();
  const router = useRouter();
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [checkoutFor, setCheckoutFor] = useState<PlanId | null>(null);

  useEffect(() => {
    /* already subscribed → straight to the workspace */
    if (auth.hydrated && auth.session && auth.planState === "subscribed") router.replace("/command");
  }, [auth.hydrated, auth.session, auth.planState, router]);

  return (
    <div className="pricing-page bg-blueprint">
      <header className="pricing-nav">
        <Link href="/" className="lnav-brand" style={{ textDecoration: "none" }}>
          <VeilGlyph size={26} /> <span>VEILORA</span>
        </Link>
        <div className="row" style={{ gap: 8 }}>
          {auth.session ? (
            <Link href="/command" className="btn ghost sm" style={{ textDecoration: "none" }}>Back to workspace</Link>
          ) : (
            <>
              <Link href="/signin" className="btn ghost sm" style={{ textDecoration: "none" }}>Sign in</Link>
              <Link href="/signup" className="btn primary sm" style={{ textDecoration: "none" }}>Start free trial</Link>
            </>
          )}
        </div>
      </header>

      <main className="pricing-main">
        <div className="pricing-hero">
          <Badge variant="sim">sandbox pricing · payments simulated</Badge>
          <h1>Simple pricing for <span className="grad-text">confidential operations</span></h1>
          <p>
            Run encrypted payroll, treasury, grants and procurement with approval workflows,
            role-scoped access and full evidence trails. Every plan includes the simulation
            sandbox; production fhEVM deployment is on Scale.
          </p>
          <CycleToggle cycle={cycle} onChange={setCycle} />
        </div>

        <PricingGrid cycle={cycle} onChoose={(p) => setCheckoutFor(p)} />

        <div className="pricing-reassure">
          <div><IconShield size={16} /><div><strong>Cancel anytime.</strong> One click from your profile — no retention dark patterns.</div></div>
          <div><IconEyeOff size={16} /><div><strong>Your data is never training data.</strong> Confidential values are encrypted end-to-end; the platform sees ciphertext.</div></div>
          <div><IconProof size={16} /><div><strong>Evidence you can hand to auditors.</strong> Every plan exports a signed evidence pack.</div></div>
        </div>

        <div className="pricing-faq">
          <h3>Questions, answered</h3>
          <div className="faq-grid">
            <div className="faq">
              <h4>What happens when my 7-day trial ends?</h4>
              <p>The workspace gates gently: everything you built is preserved, actions pause, and one upgrade click reopens every module. Nothing is deleted.</p>
            </div>
            <div className="faq">
              <h4>Can I pay on-chain?</h4>
              <p>Yes — choose the on-chain option at checkout. In this sandbox the transfer is simulated on BNB Smart Chain testnet (Chain 97); production settles a real stablecoin transfer.</p>
            </div>
            <div className="faq">
              <h4>Is the checkout real?</h4>
              <p>Not in this build — it is an honest simulation, badged SIMULATION end-to-end. Production wires Stripe Checkout and a wallet payment flow.</p>
            </div>
            <div className="faq">
              <h4>Do you offer auditor seats?</h4>
              <p>Growth and Scale include auditor and external-verifier roles with read-only, evidence-scoped access.</p>
            </div>
          </div>
        </div>
      </main>

      <footer className="pricing-foot">
        <span>VEILORA — confidential financial operations infrastructure.</span>
        <span className="num">Sandbox build · cryptography and settlement simulated · production target: Zama fhEVM on BNB Smart Chain</span>
      </footer>

      <CheckoutModal
        planId={checkoutFor}
        cycle={cycle}
        open={checkoutFor !== null}
        onClose={() => setCheckoutFor(null)}
        onDone={() => {
          const target = auth.session ? "/command" : "/signup?next=%2Fcommand";
          setCheckoutFor(null);
          router.replace(auth.session ? "/command" : target);
        }}
      />
    </div>
  );
}
