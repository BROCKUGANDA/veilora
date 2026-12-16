"use client";
/* ============================================================================
   VEILORA demo authentication, trials and billing — SANDBOX EDITION.

   Honesty contract: there is no backend in this sandbox. Sessions, the 7-day
   trial clock and subscriptions live in this browser's localStorage only.
   The Stripe checkout and the on-chain payment are *simulated end-to-end*:
   production targets real Stripe Checkout sessions and a BNB Smart Chain
   stablecoin transfer — never fake them here. Every payment reference is
   SIM_-prefixed and badged SIMULATION in the UI.
   ============================================================================ */

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from "react";
import { MEMBERS as DEMO_MEMBERS } from "./data";

export type PlanId = "starter" | "growth" | "scale";
export type PlanState = "trial" | "expired" | "subscribed";
export type BillingMethod = "card" | "onchain";
export type BillingCycle = "monthly" | "annual";

export interface Session {
  email: string;
  name: string;
  personaId: string;   /* links the session to a demo org member (RBAC demo) */
  createdAt: string;
}

export interface Subscription {
  planId: PlanId;
  cycle: BillingCycle;
  method: BillingMethod;
  startedAt: string;
  renewsAt: string;
  ref: string;         /* SIM_… simulated payment reference */
}

export interface TrialInfo {
  state: PlanState;
  trialEndsAt: string | null;
  daysLeft: number;
  hoursLeft: number;
}

interface AuthPersisted {
  v: 1;
  session: Session | null;
  trialStartedAt: string | null;
  planState: PlanState;
  subscription: Subscription | null;
}

const STORAGE_KEY = "veilora.auth.v1";
export const TRIAL_DAYS = 7;

export const PLANS: { id: PlanId; name: string; blurb: string; monthly: number; featured?: boolean; perks: string[] }[] = [
  {
    id: "starter",
    name: "Starter",
    blurb: "For small teams running their first confidential operations.",
    monthly: 199,
    perks: [
      "Up to 5 workspace members",
      "2 encrypted modules (Payroll + Treasury)",
      "50 encrypted operations / month",
      "7-day evidence retention",
      "Community support",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    blurb: "For organizations that settle confidential payroll every cycle.",
    monthly: 549,
    featured: true,
    perks: [
      "Up to 25 workspace members",
      "All modules (Treasury, Payroll, Grants, Procurement, Agents)",
      "Unlimited encrypted operations",
      "2-of-N approval workflows & delegations",
      "1-year evidence retention + export packs",
      "Priority support",
    ],
  },
  {
    id: "scale",
    name: "Scale",
    blurb: "For institutions with auditors, agents and disclosure policies.",
    monthly: 1490,
    perks: [
      "Unlimited members & organizations",
      "Dedicated fhEVM deployment on BNB Smart Chain",
      "Custom policy versions & mandate envelopes",
      "Auditor & external-verifier seats",
      "SLA-backed support + private evidence vault",
    ],
  },
];

export const priceFor = (planId: PlanId, cycle: BillingCycle): number => {
  const p = PLANS.find((x) => x.id === planId)!;
  return cycle === "annual" ? Math.round(p.monthly * 12 * 0.8) : p.monthly;
};

function load(): AuthPersisted | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthPersisted;
    if (parsed?.v !== 1) return null; /* unknown schema → fresh state */
    return parsed;
  } catch { return null; } /* corrupted storage → fresh state */
}

function persist(data: AuthPersisted) {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* quota — session stays in memory */ }
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());

interface AuthCtx {
  hydrated: boolean;
  session: Session | null;
  planState: PlanState;
  subscription: Subscription | null;
  trial: TrialInfo;
  signIn: (email: string, password: string, opts?: { personaId?: string; name?: string }) => { ok: boolean; error?: string };
  signInDemo: (personaId: string, name: string, email: string) => void;
  signUp: (name: string, email: string, password: string) => { ok: boolean; error?: string };
  signOut: () => void;
  setPersonaId: (personaId: string) => void;
  subscribe: (planId: PlanId, cycle: BillingCycle, method: BillingMethod) => Promise<Subscription>;
  cancelSubscription: () => void;
  simulateTrialExpiry: () => void;
  restoreTrial: () => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}

/** Context access without throwing when no AuthProvider is mounted (live-mode preview). */
export function useAuthOptional(): AuthCtx | null {
  return useContext(Ctx);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [trialStartedAt, setTrialStartedAt] = useState<string | null>(null);
  const [planState, setPlanState] = useState<PlanState>("trial");
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const ref = useRef({ session, trialStartedAt, planState, subscription });
  ref.current = { session, trialStartedAt, planState, subscription };

  /* ---- hydrate + expiry sweep ---- */
  useEffect(() => {
    const d = load();
    if (d) {
      setSession(d.session);
      setTrialStartedAt(d.trialStartedAt);
      setPlanState(d.planState);
      setSubscription(d.subscription);
    }
    setHydrated(true);
  }, []);

  /* expire trials on the clock (checked every 60s + on focus) */
  useEffect(() => {
    const sweep = () => {
      const cur = ref.current;
      if (cur.planState !== "trial" || !cur.trialStartedAt) return;
      if (Date.now() >= new Date(cur.trialStartedAt).getTime() + TRIAL_DAYS * 864e5) {
        setPlanState("expired");
        persist({ ...cur, planState: "expired", v: 1 });
      }
    };
    sweep();
    const iv = window.setInterval(sweep, 60_000);
    window.addEventListener("focus", sweep);
    return () => { window.clearInterval(iv); window.removeEventListener("focus", sweep); };
  }, [hydrated]);

  const write = useCallback((patch: Partial<Omit<AuthPersisted, "v">>) => {
    const next: AuthPersisted = { v: 1, ...ref.current, ...patch };
    persist(next);
    return next;
  }, []);

  const startTrialClock = useCallback((existing?: string | null) => {
    const started = existing ?? new Date().toISOString();
    setTrialStartedAt(started);
    return started;
  }, []);

  const signIn = useCallback((email: string, password: string, opts?: { personaId?: string; name?: string }) => {
    if (!isEmail(email)) return { ok: false, error: "Enter a valid email address (for example you@company.com)." };
    if (!password || password.length < 8) return { ok: false, error: "Password must be at least 8 characters." };
    const demoMember = DEMO_MEMBERS.find((m) => m.email.toLowerCase() === email.trim().toLowerCase());
    const s: Session = {
      email: email.trim(),
      name: opts?.name ?? demoMember?.name ?? email.trim().split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      personaId: opts?.personaId ?? demoMember?.id ?? "m1",
      createdAt: new Date().toISOString(),
    };
    setSession(s);
    const hadTrial = ref.current.trialStartedAt;
    const trialAt = startTrialClock(hadTrial);
    /* a returning subscriber keeps their plan; an elapsed trial stays expired */
    const trialAtMs = trialAt ? new Date(trialAt).getTime() + TRIAL_DAYS * 864e5 : Infinity;
    const planStateNext: PlanState = ref.current.subscription ? "subscribed" : Date.now() >= trialAtMs ? "expired" : "trial";
    setPlanState(planStateNext);
    write({ session: s, trialStartedAt: trialAt, planState: planStateNext, subscription: ref.current.subscription });
    return { ok: true };
  }, [startTrialClock, write]);

  const signInDemo = useCallback((personaId: string, name: string, email: string) => {
    const s: Session = { email, name, personaId, createdAt: new Date().toISOString() };
    setSession(s);
    const trialAt = startTrialClock(ref.current.trialStartedAt);
    const trialAtMs = trialAt ? new Date(trialAt).getTime() + TRIAL_DAYS * 864e5 : Infinity;
    const planStateNext: PlanState = ref.current.subscription ? "subscribed" : Date.now() >= trialAtMs ? "expired" : "trial";
    setPlanState(planStateNext);
    write({ session: s, trialStartedAt: trialAt, planState: planStateNext, subscription: ref.current.subscription });
  }, [startTrialClock, write]);

  const signUp = useCallback((name: string, email: string, password: string) => {
    if (!name || name.trim().length < 2) return { ok: false, error: "Enter your full name (at least 2 characters)." };
    if (!isEmail(email)) return { ok: false, error: "Enter a valid email address (for example you@company.com)." };
    if (!password || password.length < 8) return { ok: false, error: "Choose a password with at least 8 characters." };
    const s: Session = { email: email.trim(), name: name.trim(), personaId: "m1", createdAt: new Date().toISOString() };
    setSession(s);
    /* a subscription paid before account creation is preserved and activated */
    const sub = ref.current.subscription;
    if (sub) {
      setPlanState("subscribed");
      write({ session: s, trialStartedAt: ref.current.trialStartedAt, planState: "subscribed", subscription: sub });
    } else {
      const started = startTrialClock(null);
      setPlanState("trial");
      write({ session: s, trialStartedAt: started, planState: "trial", subscription: null });
    }
    return { ok: true };
  }, [startTrialClock, write]);

  const signOut = useCallback(() => {
    setSession(null);
    persist({ v: 1, session: null, trialStartedAt: ref.current.trialStartedAt, planState: ref.current.planState, subscription: ref.current.subscription });
  }, []);

  const setPersonaId = useCallback((personaId: string) => {
    const cur = ref.current.session;
    if (!cur) return;
    const s: Session = { ...cur, personaId };
    setSession(s);
    write({ session: s });
  }, [write]);

  /* Simulated checkout: card (Stripe test-mode target) or on-chain (BNB testnet target). */
  const subscribe = useCallback(async (planId: PlanId, cycle: BillingCycle, method: BillingMethod) => {
    await new Promise((r) => setTimeout(r, 1500));
    const sub: Subscription = {
      planId, cycle, method,
      startedAt: new Date().toISOString(),
      renewsAt: new Date(Date.now() + (cycle === "annual" ? 365 : 30) * 864e5).toISOString(),
      ref: `SIM_PAY_${Math.random().toString(16).slice(2, 10).toUpperCase()}`,
    };
    setSubscription(sub);
    setPlanState("subscribed");
    write({ subscription: sub, planState: "subscribed", session: ref.current.session, trialStartedAt: ref.current.trialStartedAt });
    return sub;
  }, [write]);

  const cancelSubscription = useCallback(() => {
    setSubscription(null);
    const st = ref.current.trialStartedAt && Date.now() < new Date(ref.current.trialStartedAt).getTime() + TRIAL_DAYS * 864e5 ? "trial" : "expired";
    setPlanState(st);
    write({ subscription: null, planState: st, session: ref.current.session, trialStartedAt: ref.current.trialStartedAt });
  }, [write]);

  /* Demo helper — see the gate without waiting a week. */
  const simulateTrialExpiry = useCallback(() => {
    const back = new Date(Date.now() - (TRIAL_DAYS + 1) * 864e5).toISOString();
    setTrialStartedAt(back);
    setPlanState("expired");
    write({ trialStartedAt: back, planState: "expired", session: ref.current.session, subscription: ref.current.subscription });
  }, [write]);

  const restoreTrial = useCallback(() => {
    const started = new Date().toISOString();
    setTrialStartedAt(started);
    setPlanState("trial");
    write({ trialStartedAt: started, planState: "trial", session: ref.current.session, subscription: ref.current.subscription });
  }, [write]);

  const trial = useMemo<TrialInfo>(() => {
    if (planState !== "trial" || !trialStartedAt) {
      return { state: planState, trialEndsAt: null, daysLeft: 0, hoursLeft: 0 };
    }
    const end = new Date(trialStartedAt).getTime() + TRIAL_DAYS * 864e5;
    const left = Math.max(0, end - Date.now());
    return {
      state: "trial",
      trialEndsAt: new Date(end).toISOString(),
      daysLeft: Math.floor(left / 864e5),
      hoursLeft: Math.floor((left % 864e5) / 36e5),
    };
  }, [planState, trialStartedAt]);

  const value = useMemo<AuthCtx>(() => ({
    hydrated, session, planState, subscription, trial,
    signIn, signInDemo, signUp, signOut, setPersonaId, subscribe, cancelSubscription, simulateTrialExpiry, restoreTrial,
  }), [hydrated, session, planState, subscription, trial, signIn, signInDemo, signUp, signOut, setPersonaId, subscribe, cancelSubscription, simulateTrialExpiry, restoreTrial]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

