"use client";
/* VEILORA sign-up — creates the demo account and starts the 7-day free trial.
   No card required; when the trial ends the workspace gates with upgrade options. */

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Badge } from "@/components/ui";
import { VeilGlyph, IconCheck, IconClock } from "@/components/Icons";

function SignUpInner() {
  const auth = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/command";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth.hydrated && auth.session) router.replace(auth.planState === "expired" ? "/upgrade" : next);
  }, [auth.hydrated, auth.session, auth.planState, next, router]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = auth.signUp(name, email, password);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not create the account."); return; }
    router.replace(auth.planState === "expired" ? "/upgrade" : next);
  };

  return (
    <div className="auth-wrap narrow">
      <div className="auth-card">
        <div className="auth-brand">
          <VeilGlyph size={34} />
          <span className="auth-brand-name">VEILORA</span>
          <Badge variant="verified">7-day free trial</Badge>
        </div>
        <h1>Create your workspace</h1>
        <p className="auth-sub">Full platform for 7 days. No card required until the trial ends.</p>

        <div className="trial-note">
          <IconClock size={15} />
          <span>
            Your trial includes every module — confidential payroll, treasury, grants, sealed-bid
            procurement and agent mandates. When it ends you choose a plan; nothing you built is deleted.
          </span>
        </div>

        <form onSubmit={submit} className="stack-2 mt-4" noValidate>
          <label className="field-label" htmlFor="name">Full name</label>
          <input id="name" className="input" autoComplete="name" placeholder="Ada Lovelace" value={name}
            onChange={(e) => { setName(e.target.value); setErr(null); }} />
          <label className="field-label" htmlFor="email">Work email</label>
          <input id="email" className="input" type="email" autoComplete="email" placeholder="you@company.com" value={email}
            onChange={(e) => { setEmail(e.target.value); setErr(null); }} />
          <label className="field-label" htmlFor="password">Password</label>
          <input id="password" className="input" type="password" autoComplete="new-password" placeholder="At least 8 characters" value={password}
            onChange={(e) => { setPassword(e.target.value); setErr(null); }} />
          {err ? <div className="form-error" role="alert">{err}</div> : null}
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? "Creating…" : "Start the 7-day trial"}
          </button>
        </form>

        <ul className="mini-perks">
          <li><IconCheck size={13} /> No card required</li>
          <li><IconCheck size={13} /> Cancel with one click</li>
          <li><IconCheck size={13} /> Data stays in this browser</li>
        </ul>

        <div className="auth-foot">
          <span>Already have an account? <Link href={`/signin?next=${encodeURIComponent(next)}`}>Sign in</Link></span>
          <span className="auth-legal">Demo account creation — nothing leaves this browser.</span>
        </div>
      </div>

      <div className="auth-side slim">
        <div className="auth-side-inner">
          <h2>What you unlock<br /><span className="grad-text">on day one</span></h2>
          <ul className="trust-list">
            <li><IconCheck size={16} /><div><strong>Run the guided demo.</strong> See encrypt → policy → approve → settle in one pass.</div></li>
            <li><IconCheck size={16} /><div><strong>Every module, every role.</strong> Switch between demo identities to feel the RBAC.</div></li>
            <li><IconCheck size={16} /><div><strong>Real evidence trail.</strong> Export audit packs; all simulated artifacts stay honestly badged.</div></li>
          </ul>
        </div>
      </div>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense fallback={<div className="auth-wrap" />}>
      <SignUpInner />
    </Suspense>
  );
}
