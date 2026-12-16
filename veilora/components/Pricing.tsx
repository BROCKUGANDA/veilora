"use client";
/* Pricing grid + simulated checkout modal (Stripe-card target and on-chain
   BNB Smart Chain target). Honesty contract: payment is simulated end-to-end
   in this sandbox — every reference is SIM_-prefixed and badged SIMULATION. */

import { useState } from "react";
import { motion } from "framer-motion";
import { PLANS, priceFor, useAuth, type BillingCycle, type BillingMethod, type PlanId } from "@/lib/auth";
import { fmtUsd } from "@/lib/format";
import { Badge, Modal } from "./ui";
import { IconCheck, IconLock, IconWallet, IconZap } from "./Icons";

export function CycleToggle({ cycle, onChange }: { cycle: BillingCycle; onChange: (c: BillingCycle) => void }) {
  return (
    <div className="seg" role="tablist" aria-label="Billing cycle">
      <button className={cycle === "monthly" ? "on" : ""} onClick={() => onChange("monthly")} role="tab" aria-selected={cycle === "monthly"}>Monthly</button>
      <button className={cycle === "annual" ? "on" : ""} onClick={() => onChange("annual")} role="tab" aria-selected={cycle === "annual"}>
        Annual <span className="save-pill">save 20%</span>
      </button>
    </div>
  );
}

export function PricingGrid({ cycle, onChoose, compact }: {
  cycle: BillingCycle;
  onChoose: (planId: PlanId) => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "plan-grid compact" : "plan-grid"}>
      {PLANS.map((p) => (
        <div key={p.id} className={p.featured ? "plan featured" : "plan"}>
          {p.featured ? <div className="plan-flag">Most chosen</div> : null}
          <div className="plan-head">
            <div className="plan-name">{p.name}</div>
            <div className="plan-price">
              <span className="plan-amount num">{fmtUsd(priceFor(p.id, cycle), { compact: false })}</span>
              <span className="plan-per">/ {cycle === "annual" ? "year" : "month"}</span>
            </div>
            <div className="plan-blurb">{p.blurb}</div>
          </div>
          <ul className="plan-perks">
            {p.perks.map((perk) => (
              <li key={perk}><IconCheck size={14} /><span>{perk}</span></li>
            ))}
          </ul>
          <button className={p.featured ? "btn primary" : "btn ghost"} onClick={() => onChoose(p.id)}>
            Choose {p.name}
          </button>
        </div>
      ))}
    </div>
  );
}

export function CheckoutModal({ planId, cycle, open, onClose, onDone }: {
  planId: PlanId | null;
  cycle: BillingCycle;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const auth = useAuth();
  const [method, setMethod] = useState<BillingMethod | null>(null);
  const [phase, setPhase] = useState<"pick" | "processing" | "done">("pick");
  const [card, setCard] = useState({ number: "4242 4242 4242 4242", exp: "12/29", cvc: "123" });
  const [err, setErr] = useState<string | null>(null);

  const plan = PLANS.find((p) => p.id === planId);
  const total = planId ? priceFor(planId, cycle) : 0;

  const close = () => { setMethod(null); setPhase("pick"); setErr(null); onClose(); };

  const payCard = async () => {
    const digits = card.number.replace(/\s/g, "");
    if (digits.length < 12 || !/^\d+$/.test(digits)) { setErr("Enter a 12–16 digit card number."); return; }
    if (!/^\d{2}\/\d{2}$/.test(card.exp)) { setErr("Expiry must look like 12/29."); return; }
    if (!/^\d{3,4}$/.test(card.cvc)) { setErr("CVC must be 3–4 digits."); return; }
    setErr(null);
    setPhase("processing");
    await auth.subscribe(planId!, cycle, "card");
    setPhase("done");
  };

  const payOnchain = async () => {
    setErr(null);
    setPhase("processing");
    await auth.subscribe(planId!, cycle, "onchain");
    setPhase("done");
  };

  return (
    <Modal open={open} onClose={close} title={phase === "done" ? "Subscription active" : `Checkout — ${plan?.name ?? ""} plan`} subtitle={phase === "done" ? undefined : `${fmtUsd(total)} billed ${cycle === "annual" ? "annually" : "monthly"} · cancel anytime`}>
      {phase === "pick" ? (
        <div className="stack-3">
          <div className="pay-choices">
            <button className={method === "card" ? "pay-choice on" : "pay-choice"} onClick={() => setMethod("card")}>
              <IconLock size={16} />
              <div>
                <div style={{ fontWeight: 600 }}>Card <span className="num" style={{ fontSize: 11, color: "var(--text-muted)" }}>· Stripe</span></div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Checkout runs in Stripe test mode in this sandbox — no card is charged.</div>
              </div>
            </button>
            <button className={method === "onchain" ? "pay-choice on" : "pay-choice"} onClick={() => setMethod("onchain")}>
              <IconWallet size={16} />
              <div>
                <div style={{ fontWeight: 600 }}>On-chain <span className="num" style={{ fontSize: 11, color: "var(--text-muted)" }}>· BNB Smart Chain</span></div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Stablecoin transfer on BNB testnet — simulated here, real wallet flow in production.</div>
              </div>
            </button>
          </div>

          {method === "card" ? (
            <div className="stack-2">
              <label className="field-label">Card number</label>
              <input className="input" value={card.number} onChange={(e) => setCard({ ...card, number: e.target.value })} inputMode="numeric" placeholder="4242 4242 4242 4242" aria-label="Card number" />
              <div className="row" style={{ gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <label className="field-label">Expiry</label>
                  <input className="input" value={card.exp} onChange={(e) => setCard({ ...card, exp: e.target.value })} placeholder="12/29" aria-label="Card expiry" />
                </div>
                <div style={{ width: 110 }}>
                  <label className="field-label">CVC</label>
                  <input className="input" value={card.cvc} onChange={(e) => setCard({ ...card, cvc: e.target.value })} placeholder="123" inputMode="numeric" aria-label="Card security code" />
                </div>
              </div>
              {err ? <div className="form-error" role="alert">{err}</div> : null}
              <button className="btn primary" onClick={payCard}><IconLock size={14} /> Pay {fmtUsd(total)}</button>
            </div>
          ) : null}

          {method === "onchain" ? (
            <div className="stack-2">
              <div className="kv">
                <div className="spread" style={{ padding: "5px 0", borderBottom: "1px solid var(--border)" }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Amount</span>
                  <span className="num">{total.toLocaleString()} USDT (test)</span>
                </div>
                <div className="spread" style={{ padding: "5px 0", borderBottom: "1px solid var(--border)" }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Network</span>
                  <span>BNB Smart Chain · Chain 97 (testnet)</span>
                </div>
                <div className="spread" style={{ padding: "5px 0" }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Wallet</span>
                  <span>Simulated demo wallet</span>
                </div>
              </div>
              <button className="btn primary" onClick={payOnchain}><IconZap size={14} /> Confirm on-chain payment (simulated)</button>
            </div>
          ) : null}

          <div className="sim-hint">
            <Badge variant="sim">SIM</Badge>
            <span>This checkout is a simulation for the sandbox. Production uses real Stripe Checkout sessions and a real BNB Smart Chain wallet transfer.</span>
          </div>
        </div>
      ) : null}

      {phase === "processing" ? (
        <div style={{ display: "grid", justifyItems: "center", gap: 12, padding: "28px 0" }}>
          <div className="pulse-ring"><IconZap size={22} /></div>
          <div style={{ fontWeight: 600 }}>{method === "card" ? "Authorizing with the payment provider…" : "Waiting for chain confirmation…"}</div>
          <div className="progress" style={{ width: 240 }}><div style={{ width: "68%" }} /></div>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Simulated — completes in a moment.</div>
        </div>
      ) : null}

      {phase === "done" ? (
        <div style={{ display: "grid", justifyItems: "center", gap: 10, padding: "12px 0" }}>
          <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 320, damping: 18 }} className="done-mark">
            <IconCheck size={26} />
          </motion.div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>You are subscribed to {plan?.name}</div>
          <div style={{ fontSize: 12.5, color: "var(--text-muted)", textAlign: "center", maxWidth: 360 }}>
            Payment reference <span className="num">{auth.subscription?.ref}</span> — a simulated artifact, clearly badged.
            The workspace is fully unlocked{auth.session ? "" : " once you create your account"}.
          </div>
          <button className="btn primary mt-2" onClick={onDone}>
            {auth.session ? "Open your workspace" : "Create your account"}
          </button>
        </div>
      ) : null}
    </Modal>
  );
}
