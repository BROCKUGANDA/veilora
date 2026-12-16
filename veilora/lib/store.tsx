"use client";
/* ============================================================================
   VEILORA workspace store — application service layer (client sandbox edition).
   Owns the explicit financial state machines, approval engine, disclosure
   grants, audit trail, notifications and simulated wallet. All on-chain
   settlement, FHE computation and persistence layers are explicitly simulated
   (see SIMULATION_NOTICE in lib/simcrypto.ts).

   Hardened per lib/hardening.ts: SafeTimers (no stray callbacks), in-flight
   dedupe (double-click atomicity), OpState transition matrix, input validation,
   approval expiry sweep, cross-tab storage sync and memory caps. Each guard
   maps to an EDGE-### case documented in lib/hardening.ts.
   ============================================================================ */

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from "react";
import * as D from "./data";
import type {
  Agent, ApiKey, ApprovalRequest, AuditEvent, Budget, Classification, DisclosureGrant,
  FinancialOperation, GrantProgram, Member, Notif, OpState, PayrollBatch,
  PayrollContributor, PolicyRule, Prefs, ProcurementRequest, Role, ToastMsg,
  TreasuryAsset, Vendor, WalletState, Webhook,
} from "./types";
import { encryptValue, idempotencyKey, simulateBudgetPolicy, simRef } from "./simcrypto";
import {
  InFlight, SafeTimers, assertTransition, canTransition, capList, sleep, waitFor,
  validateAmount, validateDurationDays, validateText,
} from "./hardening";

export interface AppState {
  org: typeof D.ORG;
  members: Member[];
  assets: TreasuryAsset[];
  budgets: Budget[];
  policies: PolicyRule[];
  contributors: PayrollContributor[];
  batches: PayrollBatch[];
  programs: GrantProgram[];
  vendors: Vendor[];
  rfqs: ProcurementRequest[];
  agents: Agent[];
  approvals: ApprovalRequest[];
  operations: FinancialOperation[];
  audit: AuditEvent[];
  notifs: Notif[];
  apiKeys: ApiKey[];
  webhooks: Webhook[];
  disclosures: DisclosureGrant[];
  wallet: WalletState;
  prefs: Prefs;
  emergencyPaused: boolean;
  /** demo identity — which org member the session is acting as (RBAC demo) */
  personaId: string;
}

const STORAGE_KEY = "veilora.workspace.v1";

function seedState(): AppState {
  return {
    org: { ...D.ORG },
    members: D.MEMBERS.map((m) => ({ ...m })),
    assets: D.ASSETS.map((a) => ({ ...a })),
    budgets: D.BUDGETS.map((b) => ({ ...b })),
    policies: D.POLICIES.map((p) => ({ ...p })),
    contributors: D.CONTRIBUTORS.map((c) => ({ ...c })),
    batches: D.BATCHES.map((b) => ({ ...b, entries: b.entries.map((e) => ({ ...e })), evidence: b.evidence.map((e) => ({ ...e })), history: b.history.map((h) => ({ ...h })) })),
    programs: D.GRANT_PROGRAMS.map((p) => ({ ...p, applications: p.applications.map((a) => ({ ...a, milestones: a.milestones.map((m) => ({ ...m })) })) })),
    vendors: D.VENDORS.map((v) => ({ ...v })),
    rfqs: D.RFQS.map((r) => ({ ...r, bids: r.bids.map((b) => ({ ...b })) })),
    agents: D.AGENTS.map((a) => ({ ...a, executions: a.executions.map((e) => ({ ...e })) })),
    approvals: D.APPROVALS.map((a) => ({ ...a, decisions: a.decisions.map((d) => ({ ...d })) })),
    operations: D.OPERATIONS.map((o) => ({ ...o })),
    audit: D.AUDIT.map((a) => ({ ...a })),
    notifs: D.NOTIFS.map((n) => ({ ...n })),
    apiKeys: D.API_KEYS.map((k) => ({ ...k })),
    webhooks: D.WEBHOOKS.map((w) => ({ ...w, deliveries: w.deliveries.map((d) => ({ ...d })) })),
    disclosures: D.DISCLOSURES.map((d) => ({ ...d })),
    wallet: { connected: false, address: "", provider: "", simulated: true },
    prefs: { motion: true, sound: false, haptics: false, compact: false, veil: false },
    emergencyPaused: false,
    personaId: D.CURRENT_USER_ID,
  };
}

export interface ImportRow { name: string; team: string; compUsd: number; }
export interface ImportSummary { total: number; added: number; duplicates: string[]; errors: string[]; }

/* ---- guided demo run — visible state machine for the Command Center ---- */
export type DemoStepKey = "validate" | "encrypt" | "policy" | "approve" | "settle";
export interface DemoStep { key: DemoStepKey; label: string; state: "pending" | "active" | "done" | "failed"; note?: string; }
export interface DemoRun {
  active: boolean;
  batchId: string | null;
  batchPeriod: string;
  steps: DemoStep[];
  startedAt: string | null;
  finishedAt: string | null;
  outcome: "running" | "settled" | "blocked";
}

const DEMO_STEPS: DemoStep[] = [
  { key: "validate", label: "Validate batch & contributors", state: "pending" },
  { key: "encrypt", label: "Encrypt every compensation input", state: "pending" },
  { key: "policy", label: "Evaluate encrypted budget policy", state: "pending" },
  { key: "approve", label: "Collect 2-of-2 officer approvals", state: "pending" },
  { key: "settle", label: "Settle & seal evidence", state: "pending" },
];

const freshDemoRun = (): DemoRun => ({
  active: false, batchId: null, batchPeriod: "", steps: DEMO_STEPS.map((s) => ({ ...s })),
  startedAt: null, finishedAt: null, outcome: "running",
});

export interface Store {
  state: AppState;
  hydrated: boolean;
  currentUser: Member;
  toasts: (ToastMsg & { action?: () => void })[];
  demoRun: DemoRun;
  pushToast: (t: Omit<ToastMsg, "id"> & { action?: () => void }) => void;
  dismissToast: (id: string) => void;
  knotPulse: (strength?: number) => void;
  actions: {
    connectWallet: () => void;
    disconnectWallet: () => void;
    setPref: (k: keyof Prefs, v: boolean) => void;
    switchPersona: (memberId: string) => void;
    /* payroll */
    addContributor: (c: { name: string; team: string; wallet: string; compUsd: number }) => void;
    importContributors: (rows: ImportRow[]) => ImportSummary;
    createBatch: (period: string) => string;
    validateBatch: (id: string) => void;
    encryptBatch: (id: string) => Promise<void>;
    requestBatchApproval: (id: string) => void;
    executeBatch: (id: string) => void;
    guidedPayrollDemo: (id?: string) => Promise<void>;
    attemptUnauthorizedDecrypt: (id: string) => void;
    /* approvals */
    decideApproval: (id: string, decision: "approved" | "rejected", reason?: string) => void;
    bulkDecide: (decision: "approved" | "rejected") => number;
    delegateApprovals: (d: { toMemberName: string; days: number; note: string }) => void;
    /* treasury */
    createBudget: (b: { name: string; period: string; amountUsd: number; policyVersion: string }) => void;
    createTreasuryOperation: (o: { title: string; amountUsd: number; recipient: string }) => Promise<void>;
    grantDisclosure: (d: { scope: string; grantedTo: string; days: number; note: string }) => void;
    revokeDisclosure: (id: string) => void;
    togglePolicy: (id: string) => void;
    /* grants */
    reviewApplication: (programId: string, appId: string, score: number) => void;
    setApplicationStatus: (programId: string, appId: string, status: "approved" | "rejected" | "review" | "submitted") => void;
    disburseMilestone: (programId: string, appId: string, milestoneId: string) => void;
    createProgram: (p: { name: string; description: string; totalUsd: number; eligibility: string[] }) => string;
    submitApplication: (programId: string, a: { applicant: string; title: string; summary: string; requestedUsd: number }) => void;
    /* procurement */
    submitBid: (rfqId: string, vendorName: string, amountUsd: number) => Promise<void>;
    createRfq: (r: { title: string; description: string; criteria: string[]; closesInDays: number }) => string;
    beginEvaluation: (rfqId: string) => void;
    awardBid: (rfqId: string, bidId: string) => void;
    discloseOutcome: (rfqId: string) => void;
    /* agents */
    createAgent: (a: { name: string; purpose: string; capabilities: string[]; spendLimitUsd: number; txLimitUsd: number; requiresHumanApproval: boolean; expiresAt: string }) => void;
    setAgentStatus: (id: string, status: Agent["status"]) => void;
    agentPrepare: (agentId: string, op: { action: string; amountUsd: number; justification: string }) => void;
    /* organization */
    inviteMember: (m: { name: string; email: string; role: Role }) => void;
    setMemberRole: (id: string, role: Role) => void;
    setMemberStatus: (id: string, status: Member["status"]) => void;
    updateOrg: (p: Partial<AppState["org"]>) => void;
    toggleEmergencyPause: () => void;
    resetWorkspace: () => void;
    /* developer */
    createApiKey: (label: string, scopes: string[]) => string;
    revokeApiKey: (id: string) => void;
    addWebhook: (url: string, events: string[]) => void;
    toggleWebhook: (id: string) => void;
    deleteWebhook: (id: string) => void;
    testWebhook: (id: string) => void;
    /* notifications */
    markAllNotifsRead: () => void;
    dismissNotif: (id: string) => void;
  };
}

const Ctx = createContext<Store | null>(null);

export function useWorkspace(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useWorkspace outside provider");
  return s;
}

const now = () => new Date().toISOString();

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(seedState);
  const [hydrated, setHydrated] = useState(false);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [demoRun, setDemoRun] = useState<DemoRun>(freshDemoRun);
  const stateRef = useRef(state);
  stateRef.current = state;
  const timers = useRef(new SafeTimers());
  const inflight = useRef(new InFlight());

  /* ---- persistence (version-checked, quota-safe) ---- EDGE-083/084/085 */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AppState & { v?: number };
        if (parsed && parsed.org && parsed.batches && parsed.prefs) {
          setState({ ...seedState(), ...parsed, prefs: { ...seedState().prefs, ...parsed.prefs }, personaId: parsed.personaId ?? D.CURRENT_USER_ID });
        }
      }
    } catch { /* corrupted storage → fresh seed (EDGE-083) */ }
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* quota — keep in memory (EDGE-085) */ }
  }, [state, hydrated]);

  /* ---- cross-tab sync: rehydrate instead of clobbering ---- EDGE-020 */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as AppState;
        if (parsed?.org && parsed?.batches && parsed?.prefs) setState({ ...seedState(), ...parsed, prefs: { ...seedState().prefs, ...parsed.prefs }, personaId: parsed.personaId ?? D.CURRENT_USER_ID });
      } catch { /* ignore malformed cross-tab payload */ }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  /* ---- unmount: every registered timer dies with the provider ---- EDGE-013 */
  useEffect(() => () => timers.current.clearAll(), []);

  /* ---- approval expiry sweep ---- EDGE-038/039 */
  useEffect(() => {
    if (!hydrated) return;
    const sweep = () => setState((p) => {
      let changed = false;
      const approvals = p.approvals.map((a) => {
        if (a.status === "pending" && a.expiresAt && Date.now() > new Date(a.expiresAt).getTime()) {
          changed = true;
          return { ...a, status: "expired" as const };
        }
        return a;
      });
      if (!changed) return p;
      const expiredIds = new Set(approvals.filter((a) => a.status === "expired").map((a) => `${a.module}:${a.opId}`));
      const batches = p.batches.map((b) => {
        if (b.state === "PENDING_APPROVAL" && expiredIds.has(`payroll:${b.id}`)) {
          return { ...b, state: "EXPIRED" as OpState, history: [...b.history, { at: now(), state: "EXPIRED" as OpState, note: "Approval window elapsed (72h) — batch expired. Create a fresh batch to retry." }] };
        }
        return b;
      });
      const operations = p.operations.map((o) => (o.state === "PENDING_APPROVAL" && expiredIds.has(`${o.module}:${o.id}`) ? { ...o, state: "EXPIRED" as OpState, updatedAt: now() } : o));
      return { ...p, approvals, batches, operations };
    });
    sweep();
    const iv = timers.current.every("approval-sweep", 30_000, sweep);
    window.addEventListener("focus", sweep);
    return () => { timers.current.cancelTag("approval-sweep"); window.removeEventListener("focus", sweep); void iv; };
  }, [hydrated]);

  const pushToast = useCallback((t: Omit<ToastMsg, "id"> & { action?: () => void }) => {
    const id = `t_${Math.random().toString(36).slice(2, 9)}`;
    setToasts((prev) => capList([...prev, { ...t, id }], 4)); /* EDGE-022/096 */
    timers.current.after(`toast-${id}`, 6400, () => setToasts((prev) => prev.filter((x) => x.id !== id)));
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((p) => p.filter((t) => t.id !== id)), []);

  const knotPulse = useCallback((strength = 1) => {
    window.dispatchEvent(new CustomEvent("veilora:effect", { detail: { strength } }));
  }, []);

  const feedback = useCallback((kind: ToastMsg["kind"]) => {
    const { prefs } = stateRef.current;
    if (prefs.sound) {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AC();
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = kind === "critical" ? 220 : kind === "warning" ? 330 : 523;
        g.gain.setValueAtTime(0.04, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
        o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.26);
      } catch { /* audio unavailable */ }
    }
    if (prefs.haptics && typeof navigator.vibrate === "function") navigator.vibrate(kind === "critical" ? [40, 60, 40] : 24);
  }, []);

  const audit = useCallback((
    module: string, actor: string, action: string, detail: string,
    classification: Classification = "PUBLIC", ref?: string,
  ) => {
    setState((p) => ({
      ...p,
      audit: capList([{ id: `au_${Math.random().toString(36).slice(2, 9)}`, at: now(), module, actor, action, detail, classification, ref }, ...p.audit], 500), /* EDGE-094/095 */
    }));
  }, []);

  const notify = useCallback((title: string, body: string, kind: Notif["kind"]) => {
    setState((p) => ({
      ...p,
      notifs: capList([{ id: `n_${Math.random().toString(36).slice(2, 9)}`, at: now(), title, body, kind, read: false }, ...p.notifs], 60), /* EDGE-096 */
    }));
  }, []);

  const currentUser = useMemo(
    () => state.members.find((m) => m.id === state.personaId) ?? state.members.find((m) => m.id === D.CURRENT_USER_ID) ?? state.members[0],
    [state.members, state.personaId],
  );

  /* Late-bound self reference so orchestration actions can compose others. */
  const actionsRef = useRef<Store["actions"] | null>(null);

  const guard = useCallback((): boolean => {
    if (stateRef.current.emergencyPaused) {
      pushToast({ kind: "critical", title: "Operations paused", body: "Emergency pause is active. Financial operations are blocked until security review completes." }); /* EDGE-092 */
      return false;
    }
    return true;
  }, [pushToast]);

  /* ---------- internal: settle an approved operation (simulated chain) ---------- */
  const settleOperation = useCallback((opId: string, txRef: string) => {
    const readOp = () => stateRef.current.operations.find((o) => o.id === opId);
    /* EDGE-018: never re-trigger settlement for an already-submitted op */
    const op0 = readOp();
    if (!op0 || !canTransition(op0.state, "SUBMITTED")) return;

    setState((p) => ({
      ...p,
      operations: p.operations.map((o) => (o.id === opId ? { ...o, state: "SUBMITTED", txRef, updatedAt: now() } : o)),
    }));
    audit("settlement", "System", "operation.submitted", `Operation ${opId} submitted for settlement (SIMULATED reference ${txRef}).`, "PUBLIC", txRef);
    /* EDGE-013: registered timers — reset/unmount kills them mid-flight */
    timers.current.after(`settle-${opId}-c`, 1300, () => {
      const op = readOp();
      if (op?.state !== "SUBMITTED") return; /* EDGE-009 forward-only */
      setState((p) => ({ ...p, operations: p.operations.map((o) => (o.id === opId ? { ...o, state: "CONFIRMED", updatedAt: now() } : o)) }));
      audit("settlement", "System", "operation.confirmed", `Operation ${opId} confirmed by the network (simulated).`, "PUBLIC", txRef);
    });
    timers.current.after(`settle-${opId}-s`, 2800, () => {
      const op = readOp();
      if (op?.state !== "CONFIRMED") return; /* EDGE-009 forward-only */
      setState((p) => ({ ...p, operations: p.operations.map((o) => (o.id === opId ? { ...o, state: "SETTLED", updatedAt: now() } : o)) }));
      audit("settlement", "System", "operation.settled", `Operation ${opId} settled and reconciled (simulated).`, "PUBLIC", txRef);
    });
  }, [audit]);

  /* ---------- internal: approval lifecycle effects ---------- */
  const applyApprovalOutcome = useCallback((req: ApprovalRequest, outcome: "approved" | "rejected") => {
    setState((p) => {
      const next = { ...p };
      if (req.module === "payroll") {
        next.batches = next.batches.map((b) => b.id === req.opId
          ? { ...b, state: outcome === "approved" ? "APPROVED" : "CANCELLED", history: [...b.history, { at: now(), state: outcome === "approved" ? "APPROVED" as OpState : "CANCELLED" as OpState, note: outcome === "approved" ? "2-of-2 officer approvals collected" : "Approval rejected — batch cancelled" }] }
          : b);
      }
      if (req.module === "agents") {
        const op = next.operations.find((o) => o.id === req.opId);
        next.operations = next.operations.map((o) => o.id === req.opId
          ? { ...o, state: outcome === "approved" ? "APPROVED" : "CANCELLED", updatedAt: now() } : o);
        next.agents = next.agents.map((a) => ({
          ...a,
          executions: a.executions.map((e) => e.id === req.opId
            ? { ...e, state: outcome === "approved" ? "executed" : "rejected", detail: outcome === "approved" ? `${e.detail} Approved; executed within mandate.` : `${e.detail} Rejected by officer.`, txRef: outcome === "approved" ? simRef(e.id) : undefined, at: now() }
            : e),
          spentUsd: outcome === "approved" && op ? a.spentUsd + (op.amountUsd ?? 0) : a.spentUsd, /* EDGE-077 */
        }));
        if (outcome === "approved" && op) {
          const tx = simRef(req.opId);
          settleOperation(req.opId, tx);
        }
      }
      if (req.module === "grants" && outcome === "approved") {
        const milestoneId = req.opId.replace("op_", "");
        next.programs = next.programs.map((prog) => ({
          ...prog,
          applications: prog.applications.map((app) => ({
            ...app,
            milestones: app.milestones.map((m) => (m.id === milestoneId ? { ...m, status: "disbursed" } : m)),
          })),
        }));
        const op = next.operations.find((o) => o.id === req.opId);
        if (op) next.budgets = next.budgets.map((b) => (b.id === "b2" ? { ...b, spentUsd: b.spentUsd + (op.amountUsd ?? 0) } : b));
        const tx = simRef(req.opId);
        settleOperation(req.opId, tx);
      }
      if (req.module === "grants" && outcome === "rejected") {
        const milestoneId = req.opId.replace("op_", "");
        next.programs = next.programs.map((prog) => ({
          ...prog,
          applications: prog.applications.map((app) => ({
            ...app,
            milestones: app.milestones.map((m) => (m.id === milestoneId ? { ...m, status: "ready" } : m)),
          })),
        }));
      }
      return next;
    });
  }, [settleOperation]);

  /* ======================================================================== */
  const actions = useMemo<Store["actions"]>(() => ({
    /* ---- wallet (explicitly simulated) ---- */
    connectWallet: () => {
      setState((p) => ({ ...p, wallet: { connected: true, address: D.fakeAddr("demo-wallet"), provider: "Demo wallet — SIMULATED (wagmi/viem integration planned)", simulated: true } }));
      audit("identity", currentUser.name, "wallet.connected", "Simulated demo wallet connected. Production path: wagmi + BNB testnet.", "PUBLIC");
      pushToast({ kind: "success", title: "Demo wallet connected", body: "Simulated identity — no real chain connection in this sandbox." });
      knotPulse(1);
    },
    disconnectWallet: () => {
      setState((p) => ({ ...p, wallet: { connected: false, address: "", provider: "", simulated: true } }));
      audit("identity", currentUser.name, "wallet.disconnected", "Simulated wallet disconnected. Draft state preserved.", "PUBLIC"); /* EDGE-088 */
    },

    setPref: (k, v) => setState((p) => ({ ...p, prefs: { ...p.prefs, [k]: v } })),

    /* ---- identity (RBAC demo) ---- EDGE-091 ---- */
    switchPersona: (memberId) => {
      const target = stateRef.current.members.find((m) => m.id === memberId);
      if (!target || target.id === stateRef.current.personaId) return;
      setState((p) => ({ ...p, personaId: target.id }));
      audit("identity", `${currentUser.name} → ${target.name}`, "identity.switched", `Demo identity switched to ${target.name} (${target.role}). Access scope re-evaluated.`, "PUBLIC", target.id);
      pushToast({ kind: "info", title: `Now acting as ${target.name}`, body: `${target.role} — modules and actions re-scoped by RBAC.` });
    },

    /* ---- payroll ---- */
    addContributor: (c) => {
      if (!guard()) return;
      const vName = validateText(c.name, "Name", { min: 2, max: 80 });
      if (!vName.ok) { pushToast({ kind: "critical", title: "Cannot add contributor", body: vName.error }); return; } /* EDGE-031 */
      const vComp = validateAmount(c.compUsd, "Compensation", { max: 100000 }); /* EDGE-023/024/027 */
      if (!vComp.ok) { pushToast({ kind: "critical", title: "Cannot add contributor", body: vComp.error }); return; }
      if (stateRef.current.contributors.some((x) => x.name.toLowerCase() === c.name.trim().toLowerCase())) {
        pushToast({ kind: "warning", title: "Already on the roster", body: `${c.name.trim()} is already a contributor.` }); /* EDGE-030 */
        return;
      }
      setState((p) => ({
        ...p,
        contributors: [...p.contributors, { id: `c_${Math.random().toString(36).slice(2, 8)}`, name: c.name.trim(), team: c.team?.trim() || "Unassigned", wallet: c.wallet || D.fakeAddr(c.name), compUsd: c.compUsd, encRef: `enc_comp_${Math.random().toString(16).slice(2, 8)}`, active: true }], /* EDGE-033/034 */
      }));
      audit("payroll", currentUser.name, "contributor.added", `${c.name.trim()} added to contributor directory (compensation stored as confidential reference only).`, "ENCRYPTED");
      pushToast({ kind: "success", title: "Contributor added", body: "Compensation recorded as encrypted reference — never plaintext." });
    },
    importContributors: (rows) => {
      const st = stateRef.current;
      const duplicates: string[] = []; const errors: string[] = [];
      const clean: ImportRow[] = [];
      for (const r of rows) {
        if (!r.name || r.name.trim().length < 2) { errors.push(`Invalid name "${r.name || "(empty)"}"`); continue; } /* EDGE-029/031 */
        if (!(r.compUsd > 0) || !Number.isFinite(r.compUsd) || r.compUsd > 100000) { errors.push(`Invalid compensation for ${r.name}`); continue; } /* EDGE-023/027 */
        if (st.contributors.some((c) => c.name.toLowerCase() === r.name.trim().toLowerCase())) { duplicates.push(r.name); continue; } /* EDGE-030 */
        clean.push(r);
      }
      setState((p) => ({
        ...p,
        contributors: [...p.contributors, ...clean.map((r) => ({ id: `c_${Math.random().toString(36).slice(2, 8)}`, name: r.name.trim(), team: r.team || "Unassigned", wallet: D.fakeAddr(r.name), compUsd: r.compUsd, encRef: `enc_comp_${Math.random().toString(16).slice(2, 8)}`, active: true }))],
      }));
      audit("payroll", currentUser.name, "contributor.imported", `CSV import: ${clean.length} added, ${duplicates.length} duplicates skipped, ${errors.length} errors.`, "ENCRYPTED");
      return { total: rows.length, added: clean.length, duplicates, errors };
    },
    createBatch: (period) => {
      const p0 = period?.trim();
      if (!p0 || p0.length < 3) {
        pushToast({ kind: "critical", title: "Batch not created", body: "Give the batch a period label (at least 3 characters)." }); /* EDGE-032 */
        return "";
      }
      if (stateRef.current.batches.some((b) => !["SETTLED", "FAILED", "EXPIRED", "CANCELLED"].includes(b.state) && b.period.toLowerCase() === p0.toLowerCase())) {
        pushToast({ kind: "warning", title: "Batch already open", body: `An open batch for "${p0}" already exists — settle or cancel it first.` }); /* EDGE-032 */
        return "";
      }
      const id = `pb_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        batches: [{
          id, period: p0, state: "DRAFT", entries: [], approvalIds: [], evidence: [],
          idempotencyKey: idempotencyKey(), policyVersion: "comp-v3.2", createdAt: now(),
          history: [{ at: now(), state: "DRAFT", note: `Empty batch created for ${p0}` }],
        }, ...p.batches],
      }));
      audit("payroll", currentUser.name, "batch.created", `Batch for ${p0} created (DRAFT).`, "PUBLIC", id);
      return id;
    },
    validateBatch: (id) => {
      if (!guard()) return;
      const batch = stateRef.current.batches.find((b) => b.id === id);
      if (!batch) return; /* EDGE-040-style no-op */
      if (!canTransition(batch.state, "VALIDATING")) {
        pushToast({ kind: "warning", title: "Validation blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — validation happens once, on a draft.` }); /* EDGE-001/047/012 */
        audit("payroll", "Policy engine", "transition.blocked", `VALIDATING blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
        return;
      }
      if (batch.entries.length === 0) {
        pushToast({ kind: "critical", title: "Nothing to validate", body: "The batch has no entries — add contributors first." }); /* EDGE-002 */
        return;
      }
      const seen = new Set<string>();
      for (const e of batch.entries) {
        if (seen.has(e.contributorId)) {
          pushToast({ kind: "critical", title: "Duplicate entries", body: `${e.contributorName} appears twice — remove the duplicate before validating.` }); /* EDGE-056 */
          return;
        }
        seen.add(e.contributorId);
        if (!(e.amountUsd > 0)) {
          pushToast({ kind: "critical", title: "Invalid amount", body: `${e.contributorName} has a zero or negative amount.` }); /* EDGE-024 */
          return;
        }
      }
      setState((p) => ({ ...p, batches: p.batches.map((b) => b.id === id && b.state === "DRAFT" ? { ...b, state: "VALIDATING", history: [...b.history, { at: now(), state: "VALIDATING" as OpState, note: "Entry schema, duplicates and contributor status validated" }] } : b) }));
      audit("payroll", currentUser.name, "batch.validated", `Batch ${id} validated: schema, duplicates, contributor eligibility.`, "PUBLIC", id);
      pushToast({ kind: "success", title: "Validation complete", body: "Entries checked: schema, duplicates, eligibility." });
    },
    encryptBatch: async (id) => {
      if (!guard()) return;
      if (!inflight.current.begin(`encrypt-${id}`)) return; /* EDGE-016-style dedupe */
      try {
        const batch = stateRef.current.batches.find((b) => b.id === id);
        if (!batch) return;
        if (!canTransition(batch.state, "ENCRYPTING")) {
          pushToast({ kind: "warning", title: "Encryption blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — validate the draft first.` }); /* EDGE-048 */
          audit("payroll", "Policy engine", "transition.blocked", `ENCRYPTING blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
          return;
        }
        const policy = stateRef.current.policies.find((pl) => pl.version === batch.policyVersion);
        setState((p) => ({ ...p, batches: p.batches.map((b) => b.id === id ? { ...b, state: "ENCRYPTING", history: [...b.history, { at: now(), state: "ENCRYPTING" as OpState, note: `Client-side encryption of ${b.entries.length} confidential inputs` }] } : b) }));
        const enc = await Promise.all(batch.entries.map(async (e) => ({ ...e, encRef: (await encryptValue(String(e.amountUsd))).encRef })));
        const total = batch.entries.reduce((s, e) => s + e.amountUsd, 0);
        const budget = stateRef.current.budgets.find((b) => b.name === "Monthly compensation")?.amountUsd ?? 80000; /* EDGE-052 */
        const cap = 6000; /* EDGE-053 */
        const checks = simulateBudgetPolicy(total, budget, cap, batch.entries);
        const passed = checks.every((c) => c.passed);
        if (!canTransition("ENCRYPTING", passed ? "READY_FOR_APPROVAL" : "FAILED")) return; /* paranoia — matrix guarantees this */
        setState((p) => ({
          ...p,
          batches: p.batches.map((b) => b.id === id ? {
            ...b,
            entries: enc,
            state: passed ? "READY_FOR_APPROVAL" : "FAILED",
            budgetCheck: checks[0], limitCheck: checks[1],
            history: [...b.history, { at: now(), state: (passed ? "READY_FOR_APPROVAL" : "FAILED") as OpState, note: passed ? "Encrypted budget policy satisfied (comp-v3.2)" : "Encrypted policy check failed — operation stopped, never silently downgraded" }],
          } : b),
        }));
        audit("payroll", currentUser.name, passed ? "policy.satisfied" : "policy.violated", `Encrypted evaluation ${checks.map((c) => c.expression).join(" ∧ ")} → ${passed ? "PASS" : "FAIL"}. ${policy ? "Pinned " + policy.version : ""}`, "ENCRYPTED", id);
        pushToast(passed
          ? { kind: "success", title: "Encryption complete", body: `${enc.length} inputs encrypted; encrypted budget policy satisfied.` }
          : { kind: "critical", title: "Policy violation", body: "Encrypted check failed. Operation stopped — no silent downgrade." }); /* EDGE-003/051 */
        knotPulse(passed ? 1 : 0.4);
        feedback(passed ? "success" : "critical");
      } finally {
        inflight.current.end(`encrypt-${id}`);
      }
    },
    requestBatchApproval: (id) => {
      if (!guard()) return;
      const batch = stateRef.current.batches.find((b) => b.id === id);
      if (!batch) return;
      if (!canTransition(batch.state, "PENDING_APPROVAL")) {
        pushToast({ kind: "warning", title: "Approval blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — request approval after encryption passes.` }); /* EDGE-005/049 */
        audit("payroll", "Policy engine", "transition.blocked", `PENDING_APPROVAL blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
        return;
      }
      if (batch.approvalIds.length > 0) {
        pushToast({ kind: "warning", title: "Approval already open", body: "This batch already has an approval request." }); /* EDGE-005 */
        return;
      }
      const aprId = `apr_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        batches: p.batches.map((b) => b.id === id ? { ...b, state: "PENDING_APPROVAL", approvalIds: [...b.approvalIds, aprId], history: [...b.history, { at: now(), state: "PENDING_APPROVAL" as OpState, note: `Approval request ${aprId} opened (2-of-2 officers)` }] } : b),
        approvals: [{
          id: aprId, module: "payroll", title: `${batch.period} payroll settlement — ${batch.entries.length} contributors`,
          context: `Encrypted batch satisfies policy ${batch.policyVersion}. Officer approval required before execution.`,
          requestedBy: `${currentUser.name} (${currentUser.role})`, requiredCount: 2, decisions: [], status: "pending",
          expiresAt: new Date(Date.now() + 72 * 3600e3).toISOString(), opId: id, createdAt: now(),
        }, ...p.approvals],
      }));
      audit("payroll", currentUser.name, "approval.requested", `Batch ${id} submitted for 2-of-2 officer approval.`, "PUBLIC", aprId);
      notify("Approval requested", `${batch.period} payroll batch awaits officer decisions (2-of-2).`, "info");
      pushToast({ kind: "info", title: "Approval requested", body: "2-of-2 officers notified. Batch locked until decision." });
    },
    executeBatch: (id) => {
      if (!guard()) return;
      if (!inflight.current.begin(`execute-${id}`)) return; /* EDGE-016 double-click atomicity */
      try {
        const st = stateRef.current;
        const batch = st.batches.find((b) => b.id === id);
        if (!batch) return;
        if (!canTransition(batch.state, "SUBMITTED")) {
          pushToast({ kind: "warning", title: "Settlement blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — only approved batches can settle.` }); /* EDGE-008/010/050 */
          audit("payroll", "Policy engine", "transition.blocked", `SUBMITTED blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
          return;
        }
        const tx = simRef(`settle-${id}`);
        const total = batch.entries.reduce((s, e) => s + e.amountUsd, 0);
        setState((p) => ({
          ...p,
          batches: p.batches.map((b) => b.id === id ? {
            ...b, state: "SUBMITTED", txRef: tx,
            history: [...b.history, { at: now(), state: "SUBMITTED" as OpState, note: `Settlement submitted (simulated reference ${tx})` }],
            evidence: [
              { label: "Settlement reference", value: tx, kind: "hash", simulated: true },
              { label: "Policy version pinned", value: b.policyVersion, kind: "policy", simulated: false },
              { label: "Approvals", value: "2-of-2 officers", kind: "approval", simulated: false },
              { label: "Idempotency key", value: b.idempotencyKey, kind: "idempotency", simulated: false },
              { label: "Encrypted aggregate", value: "disclosed to authorized officers only", kind: "computation", simulated: false },
              { label: "Submitted at", value: now(), kind: "timestamp", simulated: false },
            ],
          } : b),
          budgets: p.budgets.map((b) => (b.name === "Monthly compensation" ? { ...b, spentUsd: b.spentUsd + total } : b)), /* EDGE-054 atomic */
        }));
        audit("settlement", currentUser.name, "operation.submitted", `Batch ${id} submitted for settlement — SIMULATED reference ${tx}.`, "PUBLIC", tx);
        pushToast({ kind: "info", title: "Settlement submitted", body: "Simulated settlement pipeline: SUBMITTED → CONFIRMED → SETTLED." });
        feedback("info");
        timers.current.after(`pay-${id}-c`, 1400, () => {
          const b = stateRef.current.batches.find((x) => x.id === id);
          if (b?.state !== "SUBMITTED") return; /* EDGE-009 */
          setState((p) => ({ ...p, batches: p.batches.map((x) => x.id === id ? { ...x, state: "CONFIRMED", history: [...x.history, { at: now(), state: "CONFIRMED" as OpState, note: "Settlement confirmed by the network (simulated)" }] } : x) }));
        });
        timers.current.after(`pay-${id}-s`, 3000, () => {
          const b = stateRef.current.batches.find((x) => x.id === id);
          if (b?.state !== "CONFIRMED") return; /* EDGE-009 */
          setState((p) => ({ ...p, batches: p.batches.map((x) => x.id === id ? { ...x, state: "SETTLED", history: [...x.history, { at: now(), state: "SETTLED" as OpState, note: "Settlement reconciled; evidence sealed" }] } : x) }));
          audit("payroll", "System", "payroll.settled", `Batch ${id} settled and reconciled; evidence sealed (simulated chain).`, "ENCRYPTED", tx);
          notify("Payroll settled", `${batch.period} batch settled. Aggregate evidence sealed; individual amounts remain confidential.`, "success");
          pushToast({ kind: "success", title: "Payroll settled", body: "Evidence sealed. Encrypted values were never exposed." });
          knotPulse(1.4);
          feedback("success");
        });
      } finally {
        inflight.current.end(`execute-${id}`);
      }
    },

    /* ---- guided demo (encrypt → policy → approve → settle) ---- */
    guidedPayrollDemo: async (targetId) => {
      const a = actionsRef.current;
      if (!a) return;
      if (!guard()) return;
      if (!inflight.current.begin("guided-demo")) {
        pushToast({ kind: "warning", title: "Demo already running", body: "Wait for the current guided demo to finish." }); /* EDGE-015 */
        return;
      }
      const step = (key: DemoStepKey, patch: Partial<DemoStep>) =>
        setDemoRun((d) => ({ ...d, steps: d.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));
      const note = (text: string) => setDemoRun((d) => ({ ...d, batchPeriod: d.batchPeriod }));
      void note;

      try {
        /* pick target: requested id, else the December seed batch; skip to a fresh batch when terminal */
        let run0 = freshDemoRun();
        let batch = targetId ? stateRef.current.batches.find((b) => b.id === targetId) : undefined;
        if (!batch) batch = stateRef.current.batches.find((b) => b.id === "pb_dec_2026");
        const terminal = batch && ["SETTLED", "FAILED", "EXPIRED", "CANCELLED"].includes(batch.state);
        if (!batch || terminal || batch.state === "VALIDATING" || batch.state === "ENCRYPTING") {
          /* build a fresh demo batch from the active roster — demo is repeatable */
          const budget = stateRef.current.budgets.find((b) => b.name === "Monthly compensation");
          const ceiling = budget?.amountUsd ?? 80000;
          const cap = 6000;
          const picked: typeof stateRef.current.contributors = [];
          let total = 0;
          for (const c of stateRef.current.contributors.filter((c) => c.active)) {
            if (c.compUsd > cap) continue; /* EDGE-025 */
            if (total + c.compUsd > Math.floor(ceiling * 0.92)) break;
            picked.push(c); total += c.compUsd;
          }
          if (picked.length === 0) {
            pushToast({ kind: "critical", title: "Demo cannot start", body: "No eligible contributors under the per-cap reference cap." });
            return;
          }
          const id = `pb_${Math.random().toString(36).slice(2, 8)}`;
          const period = `Guided demo — ${new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
          const entries = picked.map((c) => ({ id: `pe_${Math.random().toString(36).slice(2, 7)}`, contributorId: c.id, contributorName: c.name, team: c.team, amountUsd: c.compUsd, encRef: "" }));
          /* build the batch object locally — stateRef is stale until the next render,
             so we must not re-read it here (fixed: demo silently aborted after seeding) */
          const fresh: PayrollBatch = {
            id, period, state: "DRAFT", entries, approvalIds: [], evidence: [],
            idempotencyKey: idempotencyKey(), policyVersion: "comp-v3.2", createdAt: now(),
            history: [{ at: now(), state: "DRAFT", note: `Guided demo batch with ${entries.length} contributors` }],
          };
          setState((p) => ({ ...p, batches: [fresh, ...p.batches] }));
          batch = fresh;
          run0.batchId = id; run0.batchPeriod = period;
          /* let React flush the seed before dependent actions read stateRef */
          await sleep(80);
        }
        if (!batch) return;
        const batchId = batch.id;
        const batchPeriod = batch.period;
        run0.batchId = run0.batchId || batchId;
        run0.batchPeriod = run0.batchPeriod || batchPeriod;
        run0.active = true;
        run0.startedAt = now();
        setDemoRun(run0);

        pushToast({ kind: "info", title: "Guided demo started", body: `Watch "${batchPeriod}": encrypt → policy → approve → settle.` });

        /* 1 — validate */
        step("validate", { state: "active" });
        a.validateBatch(batchId);
        await waitFor(() => stateRef.current.batches.find((b) => b.id === batchId)?.state === "VALIDATING", 3000);
        let b = stateRef.current.batches.find((x) => x.id === batchId);
        if (b?.state !== "VALIDATING") {
          step("validate", { state: "failed", note: "Validation could not complete — see the payroll page for details." });
          setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: now() }));
          return;
        }
        step("validate", { state: "done" });

        /* 2 — encrypt (includes policy evaluation inside encryptBatch) */
        step("encrypt", { state: "active" });
        await a.encryptBatch(batchId);
        await waitFor(() => ["READY_FOR_APPROVAL", "FAILED"].includes(stateRef.current.batches.find((x) => x.id === batchId)?.state ?? ""), 6000);
        b = stateRef.current.batches.find((x) => x.id === batchId);
        if (b?.state !== "READY_FOR_APPROVAL") {
          step("encrypt", { state: "failed", note: "Encryption did not complete." });
          step("policy", { state: "failed", note: "Encrypted policy check did not pass — the operation stopped honestly." });
          setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: now() }));
          pushToast({ kind: "critical", title: "Demo halted", body: "Encrypted policy check did not pass — operation stopped honestly." }); /* EDGE-003 */
          return;
        }
        step("encrypt", { state: "done" });
        step("policy", { state: "active" });
        await sleep(600);
        step("policy", { state: "done", note: "Encrypted aggregate ≤ encrypted budget · every entry ≤ cap" });

        /* 3 — approvals (2-of-2) */
        step("approve", { state: "active" });
        a.requestBatchApproval(batchId);
        await waitFor(() => stateRef.current.approvals.some((x) => x.module === "payroll" && x.opId === batchId && x.status === "pending"), 3000);
        const req = stateRef.current.approvals.find((x) => x.module === "payroll" && x.opId === batchId && x.status === "pending");
        if (req) {
          await sleep(700);
          setState((p) => ({
            ...p,
            approvals: p.approvals.map((x) => (x.id === req.id ? {
              ...x, status: "approved",
              decisions: [
                { memberId: "m4", name: "Sofia Alvarez", role: "Approver" as const, decision: "approved" as const, at: now() },
                { memberId: "m5", name: "Jonas Weber", role: "Approver" as const, decision: "approved" as const, at: now() },
              ],
            } : x)),
          }));
          audit("approvals", "S. Alvarez + J. Weber (officers)", "approval.approved", `2-of-2 officer approvals collected for ${req.title}.`, "PUBLIC", req.id);
          applyApprovalOutcome(req, "approved");
        }
        const approved = await waitFor(() => stateRef.current.batches.find((x) => x.id === batchId)?.state === "APPROVED", 4000);
        if (!approved) {
          step("approve", { state: "failed", note: "Approvals did not reach the 2-of-2 threshold." });
          setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: now() }));
          return;
        }
        step("approve", { state: "done" });

        /* 4 — settle */
        step("settle", { state: "active" });
        a.executeBatch(batchId);
        const settled = await waitFor(() => stateRef.current.batches.find((x) => x.id === batchId)?.state === "SETTLED", 8000);
        if (!settled) {
          step("settle", { state: "failed", note: "Settlement is still in flight — check the payroll page." });
          setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: now() }));
          return;
        }
        step("settle", { state: "done", note: "Settled on the simulated chain; evidence sealed." });
        setDemoRun((d) => ({ ...d, active: false, outcome: "settled", finishedAt: now() }));
        pushToast({ kind: "success", title: "Guided demo complete", body: "Encrypt → policy → approve → settle finished. Evidence sealed, amounts still confidential." });
        knotPulse(1.6);
        feedback("success");
      } finally {
        inflight.current.end("guided-demo");
      }
    },

    attemptUnauthorizedDecrypt: (id) => {
      audit("security", `${currentUser.name} (${currentUser.role})`, "decryption.denied", `Attempted decryption of batch ${id} without disclosure grant — denied by access control; incident logged.`, "RESTRICTED", id); /* EDGE-093 */
      pushToast({ kind: "critical", title: "Decryption denied", body: "No disclosure grant for this role. Incident logged in the audit trail." });
      notify("Security incident", "Unauthorized decryption attempt blocked and logged.", "critical");
      knotPulse(0.3);
    },

    /* ---- approvals ---- */
    decideApproval: (id, decision, reason) => {
      if (!guard()) return;
      if (!inflight.current.begin(`decide-${id}`)) return; /* EDGE-017 */
      try {
        const req = stateRef.current.approvals.find((a) => a.id === id);
        if (!req || req.status !== "pending") {
          if (req && req.status === "expired") pushToast({ kind: "warning", title: "Request expired", body: "The approval window elapsed — the linked operation was expired." }); /* EDGE-035/038 */
          return;
        }
        if (req.decisions.some((d) => d.memberId === currentUser.id)) {
          pushToast({ kind: "warning", title: "Already decided", body: "You already recorded a decision on this request." }); /* EDGE-036 */
          return;
        }
        const trimmed = (reason ?? "").slice(0, 280); /* EDGE-046 */
        const decisionRecord = { memberId: currentUser.id, name: currentUser.name, role: currentUser.role, decision, at: now() };
        const decisions = [...req.decisions, decisionRecord];
        const reached = decisions.filter((d) => d.decision === "approved").length >= req.requiredCount;
        const rejected = decisions.some((d) => d.decision === "rejected");
        const status: ApprovalRequest["status"] = rejected ? "rejected" : reached ? "approved" : "pending"; /* EDGE-037 */
        setState((p) => ({ ...p, approvals: p.approvals.map((a) => (a.id === id ? { ...a, decisions, status } : a)) }));
        audit("approvals", currentUser.name, `approval.${decision}`, `${req.title} — ${decision}${trimmed ? `: ${trimmed}` : ""}.`, "PUBLIC", id);
        notify(`Approval ${decision}`, req.title, decision === "approved" ? "success" : "critical");
        if (status !== "pending") applyApprovalOutcome(req, rejected ? "rejected" : "approved");
        pushToast({ kind: decision === "approved" ? "success" : "critical", title: `Decision recorded: ${decision}`, body: rejected ? "Linked operation cancelled." : reached ? "Threshold met — operation authorized." : "Awaiting remaining approvals." });
        knotPulse(decision === "approved" ? 1 : 0.5);
        feedback(decision === "approved" ? "success" : "critical");
      } finally {
        inflight.current.end(`decide-${id}`);
      }
    },

    /* ---- treasury ---- */
    createBudget: (b) => {
      const vName = validateText(b.name, "Budget name", { min: 3, max: 80 });
      if (!vName.ok) { pushToast({ kind: "critical", title: "Budget not created", body: vName.error }); return; }
      const vAmt = validateAmount(b.amountUsd, "Budget amount");
      if (!vAmt.ok) { pushToast({ kind: "critical", title: "Budget not created", body: vAmt.error }); return; } /* EDGE-026 */
      if (stateRef.current.budgets.some((x) => x.period === b.period && x.name.toLowerCase() === b.name.trim().toLowerCase())) {
        pushToast({ kind: "warning", title: "Duplicate budget", body: `A budget named "${b.name.trim()}" already exists for ${b.period}.` }); /* EDGE-061 */
        return;
      }
      setState((p) => ({ ...p, budgets: [...p.budgets, { id: `b_${Math.random().toString(36).slice(2, 8)}`, name: b.name.trim(), period: b.period, amountUsd: b.amountUsd, spentUsd: 0, policyVersion: b.policyVersion, classification: "ENCRYPTED" }] }));
      audit("treasury", currentUser.name, "budget.created", `Encrypted budget "${b.name.trim()}" (${b.period}) created, pinned to ${b.policyVersion}.`, "ENCRYPTED");
      pushToast({ kind: "success", title: "Budget created", body: "Stored as encrypted policy-bound allocation." });
    },
    createTreasuryOperation: async (o) => {
      if (!guard()) return;
      if (!inflight.current.begin("treasury-op")) return; /* EDGE-016-family */
      try {
        const vTitle = validateText(o.title, "Operation title", { min: 3, max: 120 });
        if (!vTitle.ok) { pushToast({ kind: "critical", title: "Operation blocked", body: vTitle.error }); return; } /* EDGE-059 */
        const vRecv = validateText(o.recipient, "Recipient", { min: 2, max: 80 });
        if (!vRecv.ok) { pushToast({ kind: "critical", title: "Operation blocked", body: vRecv.error }); return; } /* EDGE-058 */
        const vAmt = validateAmount(o.amountUsd, "Amount");
        if (!vAmt.ok) { pushToast({ kind: "critical", title: "Operation blocked", body: vAmt.error }); return; } /* EDGE-023/024 */
        const id = `op_${Math.random().toString(36).slice(2, 8)}`;
        const threshold = 5000; /* EDGE-057 */
        const op: FinancialOperation = {
          id, module: "treasury", title: o.title.trim(), encRef: "pending", amountUsd: o.amountUsd,
          state: "DRAFT", policyVersion: "tr-v1.7", idempotencyKey: idempotencyKey(), createdAt: now(), updatedAt: now(),
        };
        setState((p) => ({ ...p, operations: [op, ...p.operations] }));
        const ev = await encryptValue(`${o.recipient}:${o.amountUsd}`);
        setState((p) => ({ ...p, operations: p.operations.map((x) => (x.id === id ? { ...x, encRef: ev.encRef, state: "VALIDATING", updatedAt: now() } : x)) }));
        await sleep(500);
        if (stateRef.current.emergencyPaused) return; /* pause landed mid-flight */
        const needsApproval = o.amountUsd >= threshold;
        audit("treasury", currentUser.name, "policy_evaluation", `FHE.ge(amount, threshold) → ${needsApproval ? "approval required" : "auto-approved"}.`, "ENCRYPTED", id);
        if (needsApproval) {
          const aprId = `apr_${Math.random().toString(36).slice(2, 8)}`;
          setState((p) => ({
            ...p,
            operations: p.operations.map((x) => (x.id === id ? { ...x, state: "PENDING_APPROVAL", updatedAt: now() } : x)),
            approvals: [{
              id: aprId, module: "treasury", title: o.title.trim(), context: `Transfer of ${o.amountUsd.toLocaleString()} USD reference to ${o.recipient} exceeds policy threshold — 2-of-2 approval required.`,
              requestedBy: `${currentUser.name} (${currentUser.role})`, requiredCount: 2, decisions: [], status: "pending",
              expiresAt: new Date(Date.now() + 72 * 3600e3).toISOString(), opId: id, createdAt: now(),
            }, ...p.approvals],
          }));
          pushToast({ kind: "warning", title: "Approval required", body: "Encrypted threshold check requires 2-of-2 officer approval." });
        } else {
          const tx = simRef(id);
          settleOperation(id, tx);
          pushToast({ kind: "success", title: "Operation authorized", body: "Encrypted threshold satisfied — settling (simulated)." });
          knotPulse(1);
        }
      } finally {
        inflight.current.end("treasury-op");
      }
    },
    grantDisclosure: (d) => {
      const vDays = validateDurationDays(d.days, "Disclosure duration", 365);
      if (!vDays.ok) { pushToast({ kind: "critical", title: "Disclosure blocked", body: vDays.error }); return; } /* EDGE-062 */
      const id = `dg_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        disclosures: [{ id, scope: d.scope, grantedTo: d.grantedTo, grantedBy: `${currentUser.name} (${currentUser.role})`, createdAt: now(), expiresAt: new Date(Date.now() + d.days * 86400e3).toISOString(), status: "active", note: d.note }, ...p.disclosures],
      }));
      audit("security", currentUser.name, "disclosure.granted", `${d.scope} → ${d.grantedTo} for ${d.days} days. Disclosure itself is recorded.`, "RESTRICTED", id);
      pushToast({ kind: "success", title: "Disclosure granted", body: "Authorized until expiry. Revocation is prospective." });
    },
    revokeDisclosure: (id) => {
      setState((p) => ({ ...p, disclosures: p.disclosures.map((d) => (d.id === id ? { ...d, status: "revoked" } : d)) }));
      audit("security", currentUser.name, "disclosure.revoked", `Disclosure grant ${id} revoked prospectively. Already-disclosed information cannot be cryptographically recalled.`, "RESTRICTED", id);
      pushToast({ kind: "warning", title: "Disclosure revoked", body: "Future access blocked. Previously disclosed data cannot be recalled — documented limitation." });
    },
    togglePolicy: (id) => {
      setState((p) => ({ ...p, policies: p.policies.map((pl) => (pl.id === id ? { ...pl, active: !pl.active } : pl)) }));
      const pl = stateRef.current.policies.find((x) => x.id === id);
      audit("policy", currentUser.name, "policy.updated", `${pl?.name} ${pl?.active ? "deactivated" : "activated"} (version ${pl?.version}).`, "PUBLIC", id);
    },

    /* ---- grants ---- */
    reviewApplication: (programId, appId, score) => {
      const s = Math.max(0, Math.min(10, Math.round(score)));
      setState((p) => ({
        ...p,
        programs: p.programs.map((g) => (g.id === programId ? { ...g, applications: g.applications.map((a) => (a.id === appId ? { ...a, status: "review", score: s } : a)) } : g)),
      }));
      audit("grants", currentUser.name, "application.reviewed", `Application ${appId} scored ${s}/10 in sealed review.`, "RESTRICTED", appId);
    },
    setApplicationStatus: (programId, appId, status) => {
      const prog = stateRef.current.programs.find((g) => g.id === programId);
      const app = prog?.applications.find((x) => x.id === appId);
      if (!prog || !app) return;
      if (status === "approved") {
        const ask = app.requestedUsd;
        if (ask > prog.totalUsd) {
          pushToast({ kind: "critical", title: "Approval blocked", body: "Requested amount exceeds the program ceiling — adjust before approving." }); /* EDGE-066 */
          return;
        }
      }
      setState((p) => ({
        ...p,
        programs: p.programs.map((g) => (g.id === programId ? {
          ...g,
          applications: g.applications.map((a) => (a.id === appId
            ? { ...a, status, allocationEncRef: status === "approved" ? a.allocationEncRef ?? `enc_alloc_${Math.random().toString(16).slice(2, 6)}` : a.allocationEncRef, allocatedUsd: status === "approved" ? a.allocatedUsd ?? a.requestedUsd : a.allocatedUsd }
            : a)),
        } : g)),
      }));
      audit("grants", currentUser.name, `application.${status}`, `Application ${appId} ${status}; allocation recorded as encrypted reference.`, "ENCRYPTED", appId);
      pushToast({ kind: status === "approved" ? "success" : status === "rejected" ? "warning" : "info", title: `Application ${status}`, body: status === "approved" ? "Encrypted allocation created with milestones." : undefined });
    },
    disburseMilestone: (programId, appId, milestoneId) => {
      if (!guard()) return;
      if (!inflight.current.begin(`disburse-${milestoneId}`)) return; /* atomicity */
      try {
        const st = stateRef.current;
        const prog = st.programs.find((g) => g.id === programId);
        const app = prog?.applications.find((a) => a.id === appId);
        const ms = app?.milestones.find((m) => m.id === milestoneId);
        if (!prog || !app || !ms) return;
        if (ms.status !== "ready") {
          audit("grants", "Policy engine", "disbursement.blocked", `Milestone ${ms.name} is ${ms.status.toUpperCase()} — encrypted gating predicate not satisfied.`, "ENCRYPTED", milestoneId); /* EDGE-063 */
          pushToast({ kind: "critical", title: "Disbursement blocked", body: `Milestone is ${ms.status}. Encrypted gating predicate not satisfied.` });
          return;
        }
        const id = `op_${Math.random().toString(36).slice(2, 8)}`;
        const tx = simRef(milestoneId);
        setState((p) => ({
          ...p,
          programs: p.programs.map((g) => (g.id === programId ? { ...g, applications: g.applications.map((a) => (a.id === appId ? { ...a, milestones: a.milestones.map((m) => (m.id === milestoneId ? { ...m, status: "disbursed" } : m)) } : a)) } : g)),
          operations: [{ id, module: "grants", title: `Milestone disbursement — ${ms.name} (${app.applicant})`, encRef: `enc_op_${Math.random().toString(16).slice(2, 6)}`, amountUsd: ms.amountUsd, state: "SETTLED", policyVersion: "grant-v1.4", idempotencyKey: idempotencyKey(), txRef: tx, createdAt: now(), updatedAt: now() }, ...p.operations],
          budgets: p.budgets.map((b) => (b.id === "b2" ? { ...b, spentUsd: b.spentUsd + ms.amountUsd } : b)), /* EDGE-064 atomic */
        }));
        audit("grants", currentUser.name, "milestone.disbursed", `${ms.name} — ${ms.amountUsd.toLocaleString()} USD reference settled (SIMULATED ${tx}).`, "PUBLIC", tx);
        pushToast({ kind: "success", title: "Milestone disbursed", body: "Settled against encrypted allocation (simulated settlement)." });
        knotPulse(1.2);
        feedback("success");
      } finally {
        inflight.current.end(`disburse-${milestoneId}`);
      }
    },

    /* ---- procurement ---- */
    submitBid: async (rfqId, vendorName, amountUsd) => {
      if (!inflight.current.begin(`bid-${rfqId}`)) {
        pushToast({ kind: "warning", title: "Hold on", body: "A bid is already being sealed for this RFP." });
        return;
      }
      try {
        const rfq = stateRef.current.rfqs.find((r) => r.id === rfqId);
        if (!rfq) return;
        if (rfq.status !== "open") {
          pushToast({ kind: "critical", title: "Bidding closed", body: `This RFP is ${rfq.status} — new sealed offers are no longer accepted.` }); /* EDGE-069 */
          return;
        }
        if (rfq.closesAt && Date.now() > new Date(rfq.closesAt).getTime()) {
          pushToast({ kind: "critical", title: "Window elapsed", body: "The sealed-bid window has closed." }); /* EDGE-069 */
          return;
        }
        if (rfq.bids.some((b) => b.vendorName.toLowerCase() === vendorName.trim().toLowerCase())) {
          pushToast({ kind: "warning", title: "Duplicate offer", body: `${vendorName.trim()} already submitted a sealed offer for this RFP.` }); /* EDGE-068 */
          return;
        }
        const vAmt = validateAmount(amountUsd, "Bid amount");
        if (!vAmt.ok) { pushToast({ kind: "critical", title: "Bid rejected", body: vAmt.error }); return; }
        const ev = await encryptValue(String(amountUsd));
        setState((p) => ({
          ...p,
          rfqs: p.rfqs.map((r) => (r.id === rfqId ? {
            ...r,
            bids: [...r.bids, { id: `sb_${Math.random().toString(36).slice(2, 8)}`, vendorId: `v_${Math.random().toString(36).slice(2, 6)}`, vendorName: vendorName.trim(), encRef: ev.encRef, amountUsd, submittedAt: now(), valid: true }],
          } : r)),
        }));
        audit("procurement", vendorName.trim(), "bid.sealed", `Sealed offer submitted (${ev.encRef}) — stored encrypted; amount hidden until authorized disclosure.`, "ENCRYPTED", rfqId);
        pushToast({ kind: "success", title: "Offer sealed", body: "Encrypted at submission. Amounts stay hidden until authorized evaluation." });
      } finally {
        inflight.current.end(`bid-${rfqId}`);
      }
    },
    createRfq: (r) => {
      const vTitle = validateText(r.title, "RFP title", { min: 3, max: 120 });
      if (!vTitle.ok) { pushToast({ kind: "critical", title: "RFP not created", body: vTitle.error }); return ""; } /* EDGE-073 */
      const id = `rfq_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        rfqs: [{ id, title: r.title.trim(), description: r.description, status: "open", closesAt: new Date(Date.now() + Math.max(1, r.closesInDays) * 864e5).toISOString(), bids: [], criteria: r.criteria.length > 0 ? r.criteria : ["Price", "Delivery time", "Quality"], evaluators: [currentUser.name] }, ...p.rfqs],
      }));
      audit("procurement", currentUser.name, "rfq.created", `${r.title.trim()} opened for sealed bids — closes in ${Math.max(1, r.closesInDays)} day(s). Bid amounts are encrypted at commit.`, "PUBLIC", id);
      notify("RFP opened", `${r.title.trim()} is accepting sealed bids.`, "info");
      pushToast({ kind: "success", title: "RFP created", body: "Sealed-bid window is open. Countdown started." });
      return id;
    },
    beginEvaluation: (rfqId) => {
      const rfq = stateRef.current.rfqs.find((r) => r.id === rfqId);
      if (!rfq) return;
      if (rfq.status !== "open") {
        pushToast({ kind: "warning", title: "Evaluation blocked", body: `This RFP is already ${rfq.status}.` }); /* EDGE-072 */
        return;
      }
      setState((p) => ({ ...p, rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "evaluating" } : r)) }));
      audit("procurement", currentUser.name, "evaluation.begun", "Sealed evaluation window opened for authorized evaluators only.", "RESTRICTED", rfqId);
      pushToast({ kind: "info", title: "Evaluation window open", body: "Only authorized evaluators can access sealed amounts." });
    },
    awardBid: (rfqId, bidId) => {
      const rfq = stateRef.current.rfqs.find((r) => r.id === rfqId);
      const bid = rfq?.bids.find((b) => b.id === bidId);
      if (!rfq || !bid) return;
      if (rfq.status !== "evaluating") {
        pushToast({ kind: "warning", title: "Award blocked", body: "Open the evaluation window before awarding." }); /* EDGE-070 */
        return;
      }
      setState((p) => ({ ...p, rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "awarded", award: { vendorId: bid.vendorId, vendorName: bid.vendorName, bidId } } : r)) }));
      audit("procurement", currentUser.name, "award.selected", `${bid.vendorName} selected against published criteria; commercial value still sealed pending disclosure policy.`, "RESTRICTED", rfqId);
      pushToast({ kind: "success", title: "Award authorized", body: `${bid.vendorName} selected. Outcome disclosure pending.` });
    },
    discloseOutcome: (rfqId) => {
      const rfq = stateRef.current.rfqs.find((r) => r.id === rfqId);
      if (!rfq?.award) {
        pushToast({ kind: "warning", title: "Nothing to disclose", body: "Award a vendor first — disclosure follows the award." }); /* EDGE-071 */
        return;
      }
      const bid = rfq.bids.find((b) => b.id === rfq.award!.bidId);
      setState((p) => ({ ...p, rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "disclosed", disclosed: { amountUsd: bid?.amountUsd ?? 0, at: now() } } : r)) })); /* EDGE-074 */
      audit("procurement", currentUser.name, "outcome.disclosed", `Award disclosed per policy: ${rfq.award.vendorName}. Losing offers remain sealed permanently.`, "PUBLIC", rfqId);
      pushToast({ kind: "success", title: "Outcome disclosed", body: "Only the award is public; losing sealed offers stay encrypted." });
    },

    /* ---- agents ---- */
    createAgent: (a) => {
      const vName = validateText(a.name, "Agent name", { min: 2, max: 60 });
      if (!vName.ok) { pushToast({ kind: "critical", title: "Agent not created", body: vName.error }); return; }
      const vSpend = validateAmount(a.spendLimitUsd, "Lifetime spend limit", { max: 1_000_000 });
      if (!vSpend.ok) { pushToast({ kind: "critical", title: "Agent not created", body: vSpend.error }); return; } /* EDGE-080 */
      const vTx = validateAmount(a.txLimitUsd, "Per-transaction limit", { max: 1_000_000 });
      if (!vTx.ok) { pushToast({ kind: "critical", title: "Agent not created", body: vTx.error }); return; }
      if (a.expiresAt && Date.now() > new Date(a.expiresAt).getTime()) {
        pushToast({ kind: "critical", title: "Agent not created", body: "The mandate expiry must be in the future." }); /* EDGE-081 */
        return;
      }
      const id = `ag_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        agents: [{ id, name: a.name.trim(), purpose: a.purpose, mandate: ["operation.propose"], capabilities: a.capabilities, spendLimitUsd: a.spendLimitUsd, spentUsd: 0, txLimitUsd: a.txLimitUsd, requiresHumanApproval: a.requiresHumanApproval, status: "active", expiresAt: a.expiresAt, executions: [] }, ...p.agents],
      }));
      audit("agents", currentUser.name, "agent.created", `${a.name.trim()} registered with explicit mandate envelope; no wallet or decryption access granted by default.`, "PUBLIC", id);
      pushToast({ kind: "success", title: "Agent created", body: "Mandate-bound. No unrestricted wallet or decryption access." });
    },
    setAgentStatus: (id, status) => {
      setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === id ? { ...a, status } : a)) }));
      const ag = stateRef.current.agents.find((a) => a.id === id);
      audit("agents", currentUser.name, "agent.status", `${ag?.name ?? id} → ${status.toUpperCase()}. Revocation is prospective; prior executions remain evidence.`, "PUBLIC", id); /* EDGE-082 */
      pushToast({ kind: status === "revoked" ? "warning" : "info", title: `Agent ${status}`, body: status === "revoked" ? "Future operations blocked; execution history retained as evidence." : undefined });
    },
    agentPrepare: (agentId, op) => {
      const st = stateRef.current;
      const agent = st.agents.find((a) => a.id === agentId);
      if (!agent) return;
      const execId = `ae_${Math.random().toString(36).slice(2, 8)}`;
      const actor = `${agent.name} (autonomous)`;
      const vAmt = validateAmount(op.amountUsd, "Operation amount", { max: 1_000_000 });
      if (!vAmt.ok) {
        setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === agentId ? { ...a, executions: [{ id: execId, action: op.action, detail: `Blocked — ${vAmt.error}`, state: "rejected", at: now() }, ...a.executions] } : a)) }));
        pushToast({ kind: "critical", title: "Operation blocked", body: vAmt.error });
        return;
      }
      if (agent.status !== "active") { /* EDGE-075 */
        setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === agentId ? { ...a, executions: [{ id: execId, action: op.action, detail: `Blocked — agent is ${agent.status}.`, state: "rejected", at: now() }, ...a.executions] } : a)) }));
        pushToast({ kind: "critical", title: "Operation blocked", body: `Agent is ${agent.status}.` });
        return;
      }
      if (agent.expiresAt && Date.now() > new Date(agent.expiresAt).getTime()) {
        setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === agentId ? { ...a, status: "revoked", executions: [{ id: execId, action: op.action, detail: "Blocked — mandate expired; agent auto-revoked.", state: "rejected", at: now() }, ...a.executions] } : a)) }));
        pushToast({ kind: "critical", title: "Mandate expired", body: "The agent mandate elapsed — auto-revoked." });
        return;
      }
      if (op.amountUsd > agent.txLimitUsd || agent.spentUsd + op.amountUsd > agent.spendLimitUsd) { /* EDGE-076/077 */
        setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === agentId ? { ...a, executions: [{ id: execId, action: op.action, detail: `Mandate limits rejected ${op.action} (${op.amountUsd.toLocaleString()} USD reference exceeds encrypted limits).`, state: "rejected", at: now() }, ...a.executions] } : a)) }));
        audit("security", "Policy engine", "mandate.violation", `Agent ${agent.name} exceeded mandate limits (${op.action}, ${op.amountUsd.toLocaleString()} USD reference) — rejected and logged.`, "RESTRICTED", agentId); /* EDGE-078 */
        notify("Mandate limits enforced", `${agent.name} attempted an out-of-mandate operation — rejected.`, "critical");
        pushToast({ kind: "critical", title: "Rejected by mandate limits", body: "Encrypted limit check failed. Incident logged." });
        knotPulse(0.4);
        feedback("critical");
        return;
      }
      if (agent.requiresHumanApproval) {
        const execRef = execId;
        const aprId = `apr_${Math.random().toString(36).slice(2, 8)}`;
        const opId = `op_${Math.random().toString(36).slice(2, 8)}`;
        setState((p) => ({
          ...p,
          agents: p.agents.map((a) => (a.id === agentId ? { ...a, executions: [{ id: execRef, action: op.action, detail: `${op.justification || "Prepared operation"} — encrypted mandate check passed; human approval gate engaged.`, state: "awaiting_approval", at: now() }, ...a.executions] } : a)),
          approvals: [{ id: aprId, module: "agents", title: `Agent ${op.action} — ${op.amountUsd.toLocaleString()} USD reference`, context: op.justification || "Prepared within mandate; human approval gate engaged.", requestedBy: actor, requiredCount: 2, decisions: [], status: "pending", expiresAt: new Date(Date.now() + 72 * 3600e3).toISOString(), opId: execRef, createdAt: now() }, ...p.approvals],
          operations: [{ id: opId, module: "agents", title: `Agent ${op.action}`, encRef: `enc_op_${Math.random().toString(16).slice(2, 6)}`, amountUsd: op.amountUsd, state: "PENDING_APPROVAL", policyVersion: "agent-v1.1", idempotencyKey: idempotencyKey(), createdAt: now(), updatedAt: now() }, ...p.operations],
        })); /* EDGE-079 exec↔approval linkage via opId */
        audit("agents", actor, "policy_evaluation", `Mandate limits satisfied for ${op.action}; human approval gate engaged (${aprId}).`, "ENCRYPTED", agentId);
        notify("Agent gate triggered", `${agent.name} requires officer approval for ${op.action}.`, "warning");
        pushToast({ kind: "warning", title: "Human approval required", body: "Encrypted mandate check passed — escalated to 2-of-2 officers." });
        return;
      }
      const tx = simRef(execId);
      setState((p) => ({
        ...p,
        agents: p.agents.map((a) => (a.id === agentId ? { ...a, spentUsd: a.spentUsd + op.amountUsd, executions: [{ id: execId, action: op.action, detail: `${op.justification || "Prepared operation"} — executed within mandate.`, state: "executed", txRef: tx, at: now() }, ...a.executions] } : a)),
      }));
      audit("agents", actor, "operation.executed", `${op.action} executed within mandate (SIMULATED ${tx}).`, "PUBLIC", tx);
      pushToast({ kind: "success", title: "Executed within mandate", body: "Settlement simulated; evidence recorded." });
      knotPulse(1);
    },

    /* ---- organization ---- */
    inviteMember: (m) => {
      const vName = validateText(m.name, "Name", { min: 2, max: 80 });
      if (!vName.ok) { pushToast({ kind: "critical", title: "Invitation blocked", body: vName.error }); return; }
      const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m.email.trim());
      if (!emailOk) { pushToast({ kind: "critical", title: "Invitation blocked", body: "Enter a valid email address." }); return; }
      if (stateRef.current.members.some((x) => x.email.toLowerCase() === m.email.trim().toLowerCase())) {
        pushToast({ kind: "warning", title: "Already a member", body: `${m.email.trim()} is already on the workspace.` });
        return;
      }
      setState((p) => ({ ...p, members: [...p.members, { id: `m_${Math.random().toString(36).slice(2, 8)}`, name: m.name.trim(), email: m.email.trim(), role: m.role, wallet: D.fakeAddr(m.name), status: "invited", joinedAt: now() }] }));
      audit("organization", currentUser.name, "member.invited", `${m.name.trim()} invited as ${m.role}.`, "PUBLIC");
      pushToast({ kind: "success", title: "Invitation sent", body: `${m.name.trim()} invited as ${m.role}.` });
    },
    setMemberRole: (id, role) => {
      setState((p) => ({ ...p, members: p.members.map((m) => (m.id === id ? { ...m, role } : m)) }));
      const m = stateRef.current.members.find((x) => x.id === id);
      audit("organization", currentUser.name, "role.changed", `${m?.name ?? id} role → ${role}. Outstanding approvals involving former approver role will be re-evaluated.`, "PUBLIC", id); /* EDGE-041 */
      pushToast({ kind: "info", title: "Role updated", body: `${m?.name ?? "Member"} is now ${role}.` });
    },
    setMemberStatus: (id, status) => {
      setState((p) => ({ ...p, members: p.members.map((m) => (m.id === id ? { ...m, status } : m)) }));
      const m = stateRef.current.members.find((x) => x.id === id);
      const name = m?.name ?? id;
      audit("organization", currentUser.name, status === "suspended" ? "member.suspended" : "member.reinstated", `${name} ${status}. Future access revoked${status === "suspended" ? "; applicable credentials rotated; outstanding approvals re-evaluated" : ""}.`, "RESTRICTED", id);
      pushToast({ kind: status === "suspended" ? "warning" : "success", title: status === "suspended" ? "Member suspended" : "Member reinstated", body: status === "suspended" ? "Prospective access revoked; prior decrypts cannot be recalled." : undefined });
    },
    updateOrg: (p2) => {
      setState((p) => ({ ...p, org: { ...p.org, ...p2 } }));
      audit("organization", currentUser.name, "org.updated", `Settings updated: ${Object.keys(p2).join(", ")}.`, "PUBLIC");
    },
    toggleEmergencyPause: () => {
      const next = !stateRef.current.emergencyPaused;
      setState((p) => ({ ...p, emergencyPaused: next }));
      audit("security", currentUser.name, next ? "emergency.pause" : "emergency.resume", next ? "Emergency pause ENGAGED — all financial operations blocked pending security review." : "Emergency pause lifted after review.", "RESTRICTED");
      notify(next ? "Emergency pause engaged" : "Pause lifted", next ? "All confidential operations are blocked." : "Operations may resume.", next ? "critical" : "success");
      pushToast({ kind: next ? "critical" : "success", title: next ? "Emergency pause engaged" : "Pause lifted", body: next ? "Every financial operation is blocked." : "Welcome back." });
    },
    resetWorkspace: () => {
      timers.current.clearAll(); /* EDGE-014/100 */
      inflight.current.clear();
      setDemoRun(freshDemoRun());
      try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      setState(seedState()); /* EDGE-100 atomic reseed */
      pushToast({ kind: "info", title: "Workspace reset", body: "Demo data restored to seed state." });
    },

    /* ---- developer ---- */
    createApiKey: (label, scopes) => {
      const v = validateText(label, "Key label", { min: 2, max: 60 });
      if (!v.ok) { pushToast({ kind: "critical", title: "Key not created", body: v.error }); return ""; }
      const full = `vlk_demo_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 14)}`;
      setState((p) => ({ ...p, apiKeys: [{ id: `k_${Math.random().toString(36).slice(2, 8)}`, label: label.trim(), masked: `${full.slice(0, 12)}••••••••${full.slice(-4)}`, createdAt: now(), scopes, status: "active" }, ...p.apiKeys] }));
      audit("developer", currentUser.name, "apikey.created", `Demo API key "${label.trim()}" issued with scopes: ${scopes.join(", ")}. Keys in this sandbox are non-functional placeholders.`, "RESTRICTED");
      return full;
    },
    revokeApiKey: (id) => {
      setState((p) => ({ ...p, apiKeys: p.apiKeys.map((k) => (k.id === id ? { ...k, status: "revoked" } : k)) }));
      audit("developer", currentUser.name, "apikey.revoked", `API key ${id} revoked prospectively.`, "RESTRICTED", id);
      pushToast({ kind: "warning", title: "Key revoked", body: "Requests with this key will fail immediately." });
    },
    addWebhook: (url, events) => {
      const okUrl = /^https?:\/\/.+\..+/.test(url.trim());
      if (!okUrl) { pushToast({ kind: "critical", title: "Endpoint rejected", body: "Enter a valid https:// URL for the webhook endpoint." }); return; }
      setState((p) => ({ ...p, webhooks: [...p.webhooks, { id: `wh_${Math.random().toString(36).slice(2, 8)}`, url: url.trim(), events: events.length ? events : ["ping.test"], status: "active", secretMasked: `whsec_••••••••••••${Math.random().toString(16).slice(2, 6)}`, deliveries: [] }] }));
      audit("developer", currentUser.name, "webhook.created", `Endpoint ${url.trim()} subscribed to: ${events.join(", ") || "ping.test"}. Payloads are signed; consumers must be idempotent.`, "PUBLIC");
      pushToast({ kind: "success", title: "Webhook registered", body: "Signed payloads enabled; dedupe by delivery id." });
    },
    toggleWebhook: (id) => {
      setState((p) => ({ ...p, webhooks: p.webhooks.map((w) => (w.id === id ? { ...w, status: w.status === "active" ? "paused" : "active" } : w)) }));
    },
    deleteWebhook: (id) => {
      setState((p) => ({ ...p, webhooks: p.webhooks.filter((w) => w.id !== id) }));
      audit("developer", currentUser.name, "webhook.deleted", `Webhook ${id} removed.`, "PUBLIC", id);
    },
    testWebhook: (id) => {
      setState((p) => ({
        ...p,
        webhooks: p.webhooks.map((w) => (w.id === id ? { ...w, deliveries: [{ id: `wd_${Math.random().toString(36).slice(2, 8)}`, at: now(), event: "ping.test", code: 200, ms: 120 + Math.floor(Math.random() * 160) }, ...w.deliveries] } : w)),
      }));
      pushToast({ kind: "success", title: "Test delivery sent (simulated)", body: "Delivery recorded with response code 200." });
    },

    /* ---- notifications ---- */
    markAllNotifsRead: () => setState((p) => ({ ...p, notifs: p.notifs.map((n) => ({ ...n, read: true })) })),
    dismissNotif: (id) => setState((p) => ({ ...p, notifs: p.notifs.map((n) => (n.id === id ? { ...n, read: true } : n)) })),

    /* ---- bulk + delegation (approvals) ---- */
    bulkDecide: (decision) => {
      const me = currentUser.id;
      const eligible = stateRef.current.approvals.filter(
        (a) => a.status === "pending" && !a.decisions.some((d) => d.memberId === me),
      ); /* EDGE-043/044 */
      for (const a of eligible) actionsRef.current?.decideApproval(a.id, decision, decision === "approved" ? "Bulk-approved from the queue." : "Bulk-rejected from the queue.");
      return eligible.length;
    },
    delegateApprovals: (d) => {
      const days = Math.min(90, Math.max(1, d.days)); /* EDGE-045 */
      const id = `dg_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        disclosures: [{ id, scope: "approvals:decide", grantedTo: d.toMemberName, grantedBy: currentUser.name, createdAt: now(), expiresAt: new Date(Date.now() + days * 864e5).toISOString(), status: "active", note: d.note || "Delegated approval authority (time-boxed)." }, ...p.disclosures],
      }));
      audit("approvals", currentUser.name, "approval.delegated", `Decision authority delegated to ${d.toMemberName} for ${days} days — recorded as a revocable, time-boxed disclosure grant.`, "RESTRICTED", id);
      notify("Approvals delegated", `${d.toMemberName} may decide pending approvals until expiry.`, "warning");
      pushToast({ kind: "info", title: "Delegation recorded", body: `Time-boxed grant for ${d.toMemberName} created.`, action: () => actionsRef.current?.revokeDisclosure(id) });
    },

    /* ---- rfq + grant wizards + intake ---- */
    createProgram: (pg) => {
      const vName = validateText(pg.name, "Program name", { min: 3, max: 100 });
      if (!vName.ok) { pushToast({ kind: "critical", title: "Program not created", body: vName.error }); return ""; }
      const vTotal = validateAmount(pg.totalUsd, "Program ceiling");
      if (!vTotal.ok) { pushToast({ kind: "critical", title: "Program not created", body: vTotal.error }); return ""; } /* EDGE-065 */
      const id = `gp_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        programs: [{ id, name: pg.name.trim(), description: pg.description, totalUsd: pg.totalUsd, eligibility: pg.eligibility, applications: [], createdAt: now() }, ...p.programs],
      }));
      audit("grants", currentUser.name, "program.created", `${pg.name.trim()} created with encrypted ceiling reference ${pg.totalUsd.toLocaleString()} USD.`, "ENCRYPTED", id);
      pushToast({ kind: "success", title: "Program created", body: `${pg.name.trim()} is live with sealed review.` });
      return id;
    },
    submitApplication: (programId, a) => {
      const prog = stateRef.current.programs.find((g) => g.id === programId);
      if (!prog) return "";
      const vAmt = validateAmount(a.requestedUsd, "Requested amount", { max: prog.totalUsd });
      if (!vAmt.ok) { pushToast({ kind: "critical", title: "Application rejected", body: vAmt.error }); return ""; } /* EDGE-066 */
      if (prog.applications.some((x) => x.title.toLowerCase() === a.title.trim().toLowerCase())) {
        pushToast({ kind: "warning", title: "Duplicate application", body: `An application titled "${a.title.trim()}" already exists in this program.` }); /* EDGE-067 */
        return "";
      }
      const appId = `ga_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        programs: p.programs.map((pg) => (pg.id === programId ? {
          ...pg,
          applications: [{ id: appId, applicant: a.applicant, title: a.title.trim(), summary: a.summary, requestedUsd: a.requestedUsd, status: "submitted", milestones: [
            { id: "ms1", name: "Kickoff & scoping", amountUsd: Math.round(a.requestedUsd * 0.3), status: "locked", dueAt: new Date(Date.now() + 30 * 864e5).toISOString() },
            { id: "ms2", name: "Midpoint delivery", amountUsd: Math.round(a.requestedUsd * 0.4), status: "locked", dueAt: new Date(Date.now() + 60 * 864e5).toISOString() },
            { id: "ms3", name: "Final report", amountUsd: Math.round(a.requestedUsd * 0.3), status: "locked", dueAt: new Date(Date.now() + 90 * 864e5).toISOString() },
          ] }, ...pg.applications],
        } : pg)),
      }));
      audit("grants", currentUser.name, "application.received", `${a.applicant} — "${a.title.trim()}" submitted for sealed review (encrypted ask).`, "ENCRYPTED", appId);
      pushToast({ kind: "success", title: "Application received", body: "Entered pipeline at REVIEW-queued stage with milestone template." });
      return appId;
    },
  }), [audit, applyApprovalOutcome, currentUser, feedback, guard, knotPulse, notify, pushToast, settleOperation]);
  actionsRef.current = actions;

  const value = useMemo<Store>(() => ({ state, hydrated, currentUser, toasts, demoRun, pushToast, dismissToast, knotPulse, actions }), [state, hydrated, currentUser, toasts, demoRun, pushToast, dismissToast, knotPulse, actions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
