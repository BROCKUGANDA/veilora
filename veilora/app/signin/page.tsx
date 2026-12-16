"use client";
/* VEILORA sign-in — demo authentication (no backend in this sandbox).
   Pick a demo identity to experience role-based access control instantly, or
   use the email form. Credentials never leave this browser. */

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { useAuth } from "@/lib/auth";
import { Badge } from "@/components/ui";
import { VeilGlyph, IconShield, IconEyeOff, IconProof, IconCheck } from "@/components/Icons";

const DEMO_IDENTITIES = [
  { id: "m1", name: "Elena Marsh", role: "Organization owner", blurb: "Full access — every module and action" },
  { id: "m2", name: "Marcus Chen", role: "Financial controller", blurb: "Runs money movement and approvals" },
  { id: "m4", name: "Sofia Alvarez", role: "Approver", blurb: "Decides requests — cannot execute settlement" },
  { id: "m6", name: "Tunde Adeyemi", role: "Contributor", blurb: "Sees own workspace — no financial actions" },
  { id: "m7", name: "Hana Kim", role: "Auditor", blurb: "Read-only evidence and observability" },
  { id: "m10", name: "Rafael Duarte", role: "Security administrator", blurb: "Can halt everything — cannot move money" },
];

function SignInInner() {
  const auth = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/command";
  const [email, setEmail] = useState("elena@azimara.io");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth.hydrated && auth.session) router.replace(auth.planState === "expired" ? "/upgrade" : next);
  }, [auth.hydrated, auth.session, auth.planState, next, router]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = auth.signIn(email, password);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Sign-in failed."); return; }
    router.replace(auth.planState === "expired" ? "/upgrade" : next);
  };

  const demo = (id: string, name: string, emailAddr: string) => {
    auth.signInDemo(id, name, emailAddr);
    router.replace(auth.planState === "expired" ? "/upgrade" : next);
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand">
          <VeilGlyph size={34} />
          <span className="auth-brand-name">VEILORA</span>
          <Badge variant="sim">demo sign-in</Badge>
        </div>
        <h1>Welcome back</h1>
        <p className="auth-sub">Sign in to your confidential operations workspace.</p>

        <form onSubmit={submit} className="stack-2 mt-4" noValidate>
          <label className="field-label" htmlFor="email">Work email</label>
          <input
            id="email" className="input" type="email" autoComplete="email"
            placeholder="you@company.com" value={email}
            onChange={(e) => { setEmail(e.target.value); setErr(null); }}
          />
          <label className="field-label" htmlFor="password">Password</label>
          <input
            id="password" className="input" type="password" autoComplete="current-password"
            placeholder="At least 8 characters" value={password}
            onChange={(e) => { setPassword(e.target.value); setErr(null); }}
          />
          {err ? <div className="form-error" role="alert">{err}</div> : null}
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="auth-divider"><span>or continue with a demo identity</span></div>

        <div className="identity-grid">
          {DEMO_IDENTITIES.map((d) => (
            <button key={d.id} className="identity" onClick={() => demo(d.id, d.name, `${d.name.split(" ")[0].toLowerCase()}@azimara.io`)}>
              <span className="orgmark">{d.name.split(" ").map((s) => s[0]).slice(0, 2).join("")}</span>
              <span className="identity-text">
                <span className="identity-name">{d.name}</span>
                <span className="identity-role">{d.role} · {d.blurb}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="auth-foot">
          <span>No account yet? <Link href={`/signup?next=${encodeURIComponent(next)}`}>Start the 7-day trial</Link></span>
          <span className="auth-legal">Demo authentication — data lives in this browser only. Nothing is transmitted.</span>
        </div>
      </div>

      <div className="auth-side">
        <div className="auth-side-inner">
          <h2>Your financial operations.<br /><span className="grad-text">Your rules. Your privacy.</span></h2>
          <p className="auth-side-sub">
            VEILORA runs payroll, treasury, grants and procurement under encryption — amounts stay
            confidential even from the platform itself. Production targets Zama fhEVM on BNB Smart Chain.
          </p>
          <ul className="trust-list">
            <li><IconEyeOff size={16} /><div><strong>Encrypted by default.</strong> Compensation, budgets and sealed bids are never plaintext.</div></li>
            <li><IconProof size={16} /><div><strong>Every decision leaves evidence.</strong> Approvals, policies and settlements are auditable end-to-end.</div></li>
            <li><IconShield size={16} /><div><strong>Roles with teeth.</strong> Access is scoped per role; decryption needs a time-boxed disclosure grant.</div></li>
            <li><IconCheck size={16} /><div><strong>7-day free trial.</strong> Full workspace, no card required until the trial ends.</div></li>
          </ul>
          <motion.div className="auth-orbit" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }}>
            <div className="orbit-chip"><Badge variant="encrypted">encrypted</Badge> payroll · 24 contributors</div>
            <div className="orbit-chip"><Badge variant="verified">2-of-2</Badge> approvals collected</div>
            <div className="orbit-chip"><Badge variant="sim">SIM</Badge> settlement confirmed</div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="auth-wrap" />}>
      <SignInInner />
    </Suspense>
  );
}
