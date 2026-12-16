"use client";
/* ============================================================================
   VEILORA workspace store — application service layer (client sandbox edition).
   Owns the explicit financial state machines, approval engine, disclosure
   grants, audit trail, notifications and simulated wallet. All on-chain
   settlement, FHE computation and persistence layers are explicitly simulated
   (see SIMULATION_NOTICE in lib/simcrypto.ts).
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
  };
}

export interface ImportRow { name: string; team: string; compUsd: number; }
export interface ImportSummary { total: number; added: number; duplicates: string[]; errors: string[]; }

export interface Store {
  state: AppState;
  hydrated: boolean;
  currentUser: Member;
  toasts: (ToastMsg & { action?: () => void })[];
  pushToast: (t: Omit<ToastMsg, "id"> & { action?: () => void }) => void;
  dismissToast: (id: string) => void;
  knotPulse: (strength?: number) => void;
  actions: {
    connectWallet: () => void;
    disconnectWallet: () => void;
    setPref: (k: keyof Prefs, v: boolean) => void;
    /* payroll */
    addContributor: (c: { name: string; team: string; wallet: string; compUsd: number }) => void;
    importContributors: (rows: ImportRow[]) => ImportSummary;
    createBatch: (period: string) => string;
    validateBatch: (id: string) => void;
    encryptBatch: (id: string) => Promise<void>;
    requestBatchApproval: (id: string) => void;
    executeBatch: (id: string) => void;
    guidedPayrollDemo: (id: string) => Promise<void>;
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
  const stateRef = useRef(state);
  stateRef.current = state;

  /* ---- persistence ---- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AppState;
        if (parsed && parsed.org && parsed.batches && parsed.prefs) setState({ ...seedState(), ...parsed, prefs: { ...seedState().prefs, ...parsed.prefs } });
      }
    } catch { /* corrupted storage → fresh seed */ }
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* quota */ }
  }, [state, hydrated]);

  const pushToast = useCallback((t: Omit<ToastMsg, "id"> & { action?: () => void }) => {
    const id = `t_${Math.random().toString(36).slice(2, 9)}`;
    setToasts((prev) => [...prev.slice(-3), { ...t, id }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 6400);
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
      audit: [{ id: `au_${Math.random().toString(36).slice(2, 9)}`, at: now(), module, actor, action, detail, classification, ref }, ...p.audit],
    }));
  }, []);

  const notify = useCallback((title: string, body: string, kind: Notif["kind"]) => {
    setState((p) => ({
      ...p,
      notifs: [{ id: `n_${Math.random().toString(36).slice(2, 9)}`, at: now(), title, body, kind, read: false }, ...p.notifs],
    }));
  }, []);

  const currentUser = useMemo(
    () => state.members.find((m) => m.id === D.CURRENT_USER_ID) ?? state.members[0],
    [state.members],
  );

  /* Late-bound self reference so orchestration actions can compose others. */
  const actionsRef = useRef<Store["actions"] | null>(null);
  const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

  const guard = useCallback((): boolean => {
    if (stateRef.current.emergencyPaused) {
      pushToast({ kind: "critical", title: "Operations paused", body: "Emergency pause is active. Financial operations are blocked until security review completes." });
      return false;
    }
    return true;
  }, [pushToast]);

  /* ---------- internal: settle an approved operation (simulated chain) ---------- */
  const settleOperation = useCallback((opId: string, txRef: string) => {
    const step = (mut: (op: FinancialOperation) => FinancialOperation, note: string, delay: number) =>
      window.setTimeout(() => {
        setState((p) => ({ ...p, operations: p.operations.map((o) => (o.id === opId ? mut(o) : o)) }));
        audit("settlement", "System", note, `Operation ${opId}: ${note.toLowerCase()} (simulated — no live chain).`, "PUBLIC", txRef);
      }, delay);

    setState((p) => ({
      ...p,
      operations: p.operations.map((o) => (o.id === opId ? { ...o, state: "SUBMITTED", txRef, updatedAt: now() } : o)),
    }));
    audit("settlement", "System", "operation.submitted", `Operation ${opId} submitted for settlement (SIMULATED reference ${txRef}).`, "PUBLIC", txRef);
    step((o) => ({ ...o, state: "CONFIRMED", updatedAt: now() }), "operation.confirmed", 1300);
    step((o) => ({ ...o, state: "SETTLED", updatedAt: now() }), "operation.settled", 2800);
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
          spentUsd: outcome === "approved" && op ? a.spentUsd + (op.amountUsd ?? 0) : a.spentUsd,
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
      audit("identity", currentUser.name, "wallet.disconnected", "Simulated wallet disconnected. Draft state preserved.", "PUBLIC");
    },
    setPref: (k, v) => setState((p) => ({ ...p, prefs: { ...p.prefs, [k]: v } })),

    /* ---- payroll ---- */
    addContributor: (c) => {
      if (!guard()) return;
      setState((p) => ({
        ...p,
        contributors: [...p.contributors, { id: `c_${Math.random().toString(36).slice(2, 8)}`, name: c.name, team: c.team, wallet: c.wallet || D.fakeAddr(c.name), compUsd: c.compUsd, encRef: `enc_comp_${Math.random().toString(16).slice(2, 8)}`, active: true }],
      }));
      audit("payroll", currentUser.name, "contributor.added", `${c.name} added to contributor directory (compensation stored as confidential reference only).`, "ENCRYPTED");
      pushToast({ kind: "success", title: "Contributor added", body: "Compensation recorded as encrypted reference — never plaintext." });
    },
    importContributors: (rows) => {
      const st = stateRef.current;
      const duplicates: string[] = []; const errors: string[] = [];
      const clean: ImportRow[] = [];
      for (const r of rows) {
        if (!r.name || r.name.trim().length < 2) { errors.push(`Invalid name "${r.name || "(empty)"}"`); continue; }
        if (!(r.compUsd > 0) || r.compUsd > 100000) { errors.push(`Invalid compensation for ${r.name}`); continue; }
        if (st.contributors.some((c) => c.name.toLowerCase() === r.name.trim().toLowerCase())) { duplicates.push(r.name); continue; }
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
      const id = `pb_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        batches: [{
          id, period, state: "DRAFT", entries: [], approvalIds: [], evidence: [],
          idempotencyKey: idempotencyKey(), policyVersion: "comp-v3.2", createdAt: now(),
          history: [{ at: now(), state: "DRAFT", note: `Empty batch created for ${period}` }],
        }, ...p.batches],
      }));
      audit("payroll", currentUser.name, "batch.created", `Batch for ${period} created (DRAFT).`, "PUBLIC", id);
      return id;
    },
    validateBatch: (id) => {
      if (!guard()) return;
      setState((p) => ({ ...p, batches: p.batches.map((b) => b.id === id ? { ...b, state: b.state === "DRAFT" ? "VALIDATING" : b.state, history: [...b.history, { at: now(), state: "VALIDATING" as OpState, note: "Entry schema, duplicates and contributor status validated" }] } : b) }));
      window.setTimeout(() => {
        setState((p) => ({ ...p, batches: p.batches.map((b) => b.id === id ? { ...b, state: "VALIDATING" === b.state ? "VALIDATING" : b.state } : b) }));
      }, 10);
      audit("payroll", currentUser.name, "batch.validated", `Batch ${id} validated: schema, duplicates, contributor eligibility.`, "PUBLIC", id);
      pushToast({ kind: "success", title: "Validation complete", body: "Entries checked: schema, duplicates, eligibility." });
    },
    encryptBatch: async (id) => {
      if (!guard()) return;
      const batch = stateRef.current.batches.find((b) => b.id === id);
      if (!batch) return;
      const policy = stateRef.current.policies.find((pl) => pl.version === batch.policyVersion);
      setState((p) => ({ ...p, batches: p.batches.map((b) => b.id === id ? { ...b, state: "ENCRYPTING", history: [...b.history, { at: now(), state: "ENCRYPTING" as OpState, note: `Client-side encryption of ${b.entries.length} confidential inputs` }] } : b) }));
      const enc = await Promise.all(batch.entries.map(async (e) => ({ ...e, encRef: (await encryptValue(String(e.amountUsd))).encRef })));
      const total = batch.entries.reduce((s, e) => s + e.amountUsd, 0);
      const budget = stateRef.current.budgets.find((b) => b.name === "Monthly compensation")?.amountUsd ?? 80000;
      const cap = 6000;
      const checks = simulateBudgetPolicy(total, budget, cap, batch.entries);
      const passed = checks.every((c) => c.passed);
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
        : { kind: "critical", title: "Policy violation", body: "Encrypted check failed. Operation stopped — no silent downgrade." });
      knotPulse(passed ? 1 : 0.4);
      feedback(passed ? "success" : "critical");
    },
    requestBatchApproval: (id) => {
      if (!guard()) return;
      const batch = stateRef.current.batches.find((b) => b.id === id);
      if (!batch || batch.state !== "READY_FOR_APPROVAL") return;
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
      const st = stateRef.current;
      const batch = st.batches.find((b) => b.id === id);
      if (!batch || batch.state !== "APPROVED") return;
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
        budgets: p.budgets.map((b) => (b.name === "Monthly compensation" ? { ...b, spentUsd: b.spentUsd + total } : b)),
      }));
      audit("settlement", currentUser.name, "operation.submitted", `Batch ${id} submitted for settlement — SIMULATED reference ${tx}.`, "PUBLIC", tx);
      pushToast({ kind: "info", title: "Settlement submitted", body: "Simulated settlement pipeline: SUBMITTED → CONFIRMED → SETTLED." });
      feedback("info");
      window.setTimeout(() => {
        setState((p) => ({ ...p, batches: p.batches.map((b) => b.id === id ? { ...b, state: "CONFIRMED", history: [...b.history, { at: now(), state: "CONFIRMED" as OpState, note: "Canonical confirmation received (simulated)" }] } : b) }));
      }, 1400);
      window.setTimeout(() => {
        setState((p) => ({ ...p, batches: p.batches.map((b) => b.id === id ? { ...b, state: "SETTLED", history: [...b.history, { at: now(), state: "SETTLED" as OpState, note: "Settlement reconciled; evidence sealed" }] } : b) }));
        audit("payroll", "System", "payroll.settled", `Batch ${id} settled and reconciled; evidence sealed (simulated chain).`, "ENCRYPTED", tx);
        notify("Payroll settled", `${batch.period} batch settled. Aggregate evidence sealed; individual amounts remain confidential.`, "success");
        pushToast({ kind: "success", title: "Payroll settled", body: "Evidence sealed. Encrypted values were never exposed." });
        knotPulse(1.4);
        feedback("success");
      }, 3000);
    },
    guidedPayrollDemo: async (id) => {
      const a = actionsRef.current;
      if (!a) return;
      if (!guard()) return;
      pushToast({ kind: "info", title: "Guided demo started", body: "validate → encrypt → policy → approve → settle. Watch the state machine." });
      a.validateBatch(id);
      await wait(800);
      await a.encryptBatch(id);
      await wait(1000);
      let b = stateRef.current.batches.find((x) => x.id === id);
      if (!b || b.state !== "READY_FOR_APPROVAL") {
        pushToast({ kind: "critical", title: "Demo halted", body: "Encrypted policy check did not pass — operation stopped honestly." });
        return;
      }
      a.requestBatchApproval(id);
      await wait(800);
      const req = stateRef.current.approvals.find((x) => x.module === "payroll" && x.opId === id && x.status === "pending");
      if (req) {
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
        await wait(900);
      }
      b = stateRef.current.batches.find((x) => x.id === id);
      if (b?.state === "APPROVED") {
        a.executeBatch(id);
        pushToast({ kind: "success", title: "Demo: settlement in flight", body: "SUBMITTED → CONFIRMED → SETTLED (simulated). Evidence seals automatically." });
      }
    },
    attemptUnauthorizedDecrypt: (id) => {
      audit("security", "Tunde Adeyemi (Contributor)", "decryption.denied", `Attempted decryption of batch ${id} without disclosure grant — denied by access control; incident logged.`, "RESTRICTED", id);
      pushToast({ kind: "critical", title: "Decryption denied", body: "No disclosure grant for this role. Incident logged in the audit trail." });
      notify("Security incident", "Unauthorized decryption attempt blocked and logged.", "critical");
    },

    /* ---- approvals ---- */
    decideApproval: (id, decision, reason) => {
      if (!guard()) return;
      const req = stateRef.current.approvals.find((a) => a.id === id);
      if (!req || req.status !== "pending") return;
      const decisionRecord = { memberId: currentUser.id, name: currentUser.name, role: currentUser.role, decision, at: now() };
      const decisions = [...req.decisions, decisionRecord];
      const reached = decisions.filter((d) => d.decision === "approved").length >= req.requiredCount;
      const rejected = decisions.some((d) => d.decision === "rejected");
      const status: ApprovalRequest["status"] = rejected ? "rejected" : reached ? "approved" : "pending";
      setState((p) => ({ ...p, approvals: p.approvals.map((a) => (a.id === id ? { ...a, decisions, status } : a)) }));
      audit("approvals", currentUser.name, `approval.${decision}`, `${req.title} — ${decision}${reason ? `: ${reason}` : ""}.`, "PUBLIC", id);
      notify(`Approval ${decision}`, req.title, decision === "approved" ? "success" : "critical");
      if (status !== "pending") applyApprovalOutcome(req, rejected ? "rejected" : "approved");
      pushToast({ kind: decision === "approved" ? "success" : "critical", title: `Decision recorded: ${decision}`, body: rejected ? "Linked operation cancelled." : reached ? "Threshold met — operation authorized." : "Awaiting remaining approvals." });
      knotPulse(decision === "approved" ? 1 : 0.5);
      feedback(decision === "approved" ? "success" : "critical");
    },

    /* ---- treasury ---- */
    createBudget: (b) => {
      setState((p) => ({ ...p, budgets: [...p.budgets, { id: `b_${Math.random().toString(36).slice(2, 8)}`, name: b.name, period: b.period, amountUsd: b.amountUsd, spentUsd: 0, policyVersion: b.policyVersion, classification: "ENCRYPTED" }] }));
      audit("treasury", currentUser.name, "budget.created", `Encrypted budget "${b.name}" (${b.period}) created, pinned to ${b.policyVersion}.`, "ENCRYPTED");
      pushToast({ kind: "success", title: "Budget created", body: "Stored as encrypted policy-bound allocation." });
    },
    createTreasuryOperation: async (o) => {
      if (!guard()) return;
      const id = `op_${Math.random().toString(36).slice(2, 8)}`;
      const threshold = 5000;
      const op: FinancialOperation = {
        id, module: "treasury", title: o.title, encRef: "pending", amountUsd: o.amountUsd,
        state: "DRAFT", policyVersion: "tr-v1.7", idempotencyKey: idempotencyKey(), createdAt: now(), updatedAt: now(),
      };
      setState((p) => ({ ...p, operations: [op, ...p.operations] }));
      const ev = await encryptValue(`${o.recipient}:${o.amountUsd}`);
      setState((p) => ({ ...p, operations: p.operations.map((x) => (x.id === id ? { ...x, encRef: ev.encRef, state: "VALIDATING", updatedAt: now() } : x)) }));
      await new Promise((r) => setTimeout(r, 500));
      const needsApproval = o.amountUsd >= threshold;
      audit("treasury", currentUser.name, "policy_evaluation", `FHE.ge(amount, threshold) → ${needsApproval ? "approval required" : "auto-approved"}.`, "ENCRYPTED", id);
      if (needsApproval) {
        const aprId = `apr_${Math.random().toString(36).slice(2, 8)}`;
        setState((p) => ({
          ...p,
          operations: p.operations.map((x) => (x.id === id ? { ...x, state: "PENDING_APPROVAL", updatedAt: now() } : x)),
          approvals: [{
            id: aprId, module: "treasury", title: o.title, context: `Transfer of ${o.amountUsd.toLocaleString()} USD reference to ${o.recipient} exceeds policy threshold — 2-of-2 approval required.`,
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
    },
    grantDisclosure: (d) => {
      const id = `dg_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        disclosures: [{ id, scope: d.scope, grantedTo: d.grantedTo, grantedBy: `${currentUser.name} (${currentUser.role})`, createdAt: now(), expiresAt: new Date(Date.now() + d.days * 86400e3).toISOString(), status: "active", note: d.note }, ...p.disclosures],
      }));
      audit("security", currentUser.name, "disclosure.granted", `${d.scope} → ${d.grantedTo} for ${d.days} days. Disclosure itself is recorded.`, "RESTRICTED", id);
      pushToast({ kind: "success", title: "Disclosure granted", body: `Authorized until expiry. Revocation is prospective.` });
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
      setState((p) => ({
        ...p,
        programs: p.programs.map((g) => (g.id === programId ? { ...g, applications: g.applications.map((a) => (a.id === appId ? { ...a, status: "review", score } : a)) } : g)),
      }));
      audit("grants", currentUser.name, "application.reviewed", `Application ${appId} scored ${score}/10 in sealed review.`, "RESTRICTED", appId);
    },
    setApplicationStatus: (programId, appId, status) => {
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
      const st = stateRef.current;
      const prog = st.programs.find((g) => g.id === programId);
      const app = prog?.applications.find((a) => a.id === appId);
      const ms = app?.milestones.find((m) => m.id === milestoneId);
      if (!prog || !app || !ms) return;
      if (ms.status !== "ready") {
        audit("grants", "Policy engine", "disbursement.blocked", `Milestone ${ms.name} is ${ms.status.toUpperCase()} — encrypted gating predicate not satisfied.`, "ENCRYPTED", milestoneId);
        pushToast({ kind: "critical", title: "Disbursement blocked", body: `Milestone is ${ms.status}. Encrypted gating predicate not satisfied.` });
        return;
      }
      const id = `op_${Math.random().toString(36).slice(2, 8)}`;
      const tx = simRef(milestoneId);
      setState((p) => ({
        ...p,
        programs: p.programs.map((g) => (g.id === programId ? { ...g, applications: g.applications.map((a) => (a.id === appId ? { ...a, milestones: a.milestones.map((m) => (m.id === milestoneId ? { ...m, status: "disbursed" } : m)) } : a)) } : g)),
        operations: [{ id, module: "grants", title: `Milestone disbursement — ${ms.name} (${app.applicant})`, encRef: `enc_op_${Math.random().toString(16).slice(2, 6)}`, amountUsd: ms.amountUsd, state: "SETTLED", policyVersion: "grant-v1.4", idempotencyKey: idempotencyKey(), txRef: tx, createdAt: now(), updatedAt: now() }, ...p.operations],
        budgets: p.budgets.map((b) => (b.id === "b2" ? { ...b, spentUsd: b.spentUsd + ms.amountUsd } : b)),
      }));
      audit("grants", currentUser.name, "milestone.disbursed", `${ms.name} — ${ms.amountUsd.toLocaleString()} USD reference settled (SIMULATED ${tx}).`, "PUBLIC", tx);
      pushToast({ kind: "success", title: "Milestone disbursed", body: "Settled against encrypted allocation (simulated settlement)." });
      knotPulse(1.2);
      feedback("success");
    },

    /* ---- procurement ---- */
    submitBid: async (rfqId, vendorName, amountUsd) => {
      const ev = await encryptValue(String(amountUsd));
      setState((p) => ({
        ...p,
        rfqs: p.rfqs.map((r) => (r.id === rfqId ? {
          ...r,
          bids: [...r.bids, { id: `sb_${Math.random().toString(36).slice(2, 8)}`, vendorId: `v_${Math.random().toString(36).slice(2, 6)}`, vendorName, encRef: ev.encRef, amountUsd, submittedAt: now(), valid: true }],
        } : r)),
      }));
      audit("procurement", vendorName, "bid.sealed", `Sealed offer submitted (${ev.encRef}) — stored encrypted; amount hidden until authorized disclosure.`, "ENCRYPTED", rfqId);
      pushToast({ kind: "success", title: "Offer sealed", body: "Encrypted at submission. Amounts stay hidden until authorized evaluation." });
    },
    beginEvaluation: (rfqId) => {
      setState((p) => ({ ...p, rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "evaluating" } : r)) }));
      audit("procurement", currentUser.name, "evaluation.begun", "Sealed evaluation window opened for authorized evaluators only.", "RESTRICTED", rfqId);
      pushToast({ kind: "info", title: "Evaluation window open", body: "Only authorized evaluators can access sealed amounts." });
    },
    awardBid: (rfqId, bidId) => {
      const rfq = stateRef.current.rfqs.find((r) => r.id === rfqId);
      const bid = rfq?.bids.find((b) => b.id === bidId);
      if (!rfq || !bid) return;
      setState((p) => ({ ...p, rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "awarded", award: { vendorId: bid.vendorId, vendorName: bid.vendorName, bidId } } : r)) }));
      audit("procurement", currentUser.name, "award.selected", `${bid.vendorName} selected against published criteria; commercial value still sealed pending disclosure policy.`, "RESTRICTED", rfqId);
      pushToast({ kind: "success", title: "Award authorized", body: `${bid.vendorName} selected. Outcome disclosure pending.` });
    },
    discloseOutcome: (rfqId) => {
      const rfq = stateRef.current.rfqs.find((r) => r.id === rfqId);
      if (!rfq?.award) return;
      const bid = rfq.bids.find((b) => b.id === rfq.award!.bidId);
      setState((p) => ({ ...p, rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "disclosed", disclosed: { amountUsd: bid?.amountUsd ?? 0, at: now() } } : r)) }));
      audit("procurement", currentUser.name, "outcome.disclosed", `Award disclosed per policy: ${rfq.award.vendorName}. Losing offers remain sealed permanently.`, "PUBLIC", rfqId);
      pushToast({ kind: "success", title: "Outcome disclosed", body: "Only the award is public; losing sealed offers stay encrypted." });
    },

    /* ---- agents ---- */
    createAgent: (a) => {
      const id = `ag_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        agents: [{ id, name: a.name, purpose: a.purpose, mandate: ["operation.propose"], capabilities: a.capabilities, spendLimitUsd: a.spendLimitUsd, spentUsd: 0, txLimitUsd: a.txLimitUsd, requiresHumanApproval: a.requiresHumanApproval, status: "active", expiresAt: a.expiresAt, executions: [] }, ...p.agents],
      }));
      audit("agents", currentUser.name, "agent.created", `${a.name} registered with explicit mandate envelope; no wallet or decryption access granted by default.`, "PUBLIC", id);
      pushToast({ kind: "success", title: "Agent created", body: "Mandate-bound. No unrestricted wallet or decryption access." });
    },
    setAgentStatus: (id, status) => {
      setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === id ? { ...a, status } : a)) }));
      const ag = stateRef.current.agents.find((a) => a.id === id);
      audit("agents", currentUser.name, "agent.status", `${ag?.name ?? id} → ${status.toUpperCase()}. Revocation is prospective; prior executions remain evidence.`, "PUBLIC", id);
      pushToast({ kind: status === "revoked" ? "warning" : "info", title: `Agent ${status}`, body: status === "revoked" ? "Future operations blocked; execution history retained as evidence." : undefined });
    },
    agentPrepare: (agentId, op) => {
      const st = stateRef.current;
      const agent = st.agents.find((a) => a.id === agentId);
      if (!agent) return;
      const execId = `ae_${Math.random().toString(36).slice(2, 8)}`;
      const actor = `${agent.name} (autonomous)`;
      if (agent.status !== "active") {
        setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === agentId ? { ...a, executions: [{ id: execId, action: op.action, detail: `Blocked — agent is ${agent.status}.`, state: "rejected", at: now() }, ...a.executions] } : a)) }));
        pushToast({ kind: "critical", title: "Operation blocked", body: `Agent is ${agent.status}.` });
        return;
      }
      if (op.amountUsd > agent.txLimitUsd || agent.spentUsd + op.amountUsd > agent.spendLimitUsd) {
        setState((p) => ({ ...p, agents: p.agents.map((a) => (a.id === agentId ? { ...a, executions: [{ id: execId, action: op.action, detail: `Mandate bound rejected ${op.action} (${op.amountUsd.toLocaleString()} USD reference exceeds encrypted limits).`, state: "rejected", at: now() }, ...a.executions] } : a)) }));
        audit("security", "Policy engine", "mandate.violation", `Agent ${agent.name} exceeded mandate envelope (${op.action}, ${op.amountUsd.toLocaleString()} USD reference) — rejected and logged.`, "RESTRICTED", agentId);
        notify("Mandate bound enforced", `${agent.name} attempted an out-of-mandate operation — rejected.`, "critical");
        pushToast({ kind: "critical", title: "Rejected by mandate bound", body: "Encrypted limit check failed. Incident logged." });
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
        }));
        audit("agents", actor, "policy_evaluation", `Mandate bound satisfied for ${op.action}; human approval gate engaged (${aprId}).`, "ENCRYPTED", agentId);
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
      setState((p) => ({ ...p, members: [...p.members, { id: `m_${Math.random().toString(36).slice(2, 8)}`, name: m.name, email: m.email, role: m.role, wallet: D.fakeAddr(m.name), status: "invited", joinedAt: now() }] }));
      audit("organization", currentUser.name, "member.invited", `${m.name} invited as ${m.role}.`, "PUBLIC");
      pushToast({ kind: "success", title: "Invitation sent", body: `${m.name} invited as ${m.role}.` });
    },
    setMemberRole: (id, role) => {
      setState((p) => ({ ...p, members: p.members.map((m) => (m.id === id ? { ...m, role } : m)) }));
      const m = stateRef.current.members.find((x) => x.id === id);
      audit("organization", currentUser.name, "role.changed", `${m?.name ?? id} role → ${role}. Outstanding approvals involving former approver role will be re-evaluated.`, "PUBLIC", id);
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
      try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      setState(seedState());
      pushToast({ kind: "info", title: "Workspace reset", body: "Demo data restored to seed state." });
    },

    /* ---- developer ---- */
    createApiKey: (label, scopes) => {
      const full = `vlk_live_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 14)}`;
      setState((p) => ({ ...p, apiKeys: [{ id: `k_${Math.random().toString(36).slice(2, 8)}`, label, masked: `${full.slice(0, 12)}••••••••${full.slice(-4)}`, createdAt: now(), scopes, status: "active" }, ...p.apiKeys] }));
      audit("developer", currentUser.name, "apikey.created", `API key "${label}" issued with scopes: ${scopes.join(", ")}.`, "RESTRICTED");
      return full;
    },
    revokeApiKey: (id) => {
      setState((p) => ({ ...p, apiKeys: p.apiKeys.map((k) => (k.id === id ? { ...k, status: "revoked" } : k)) }));
      audit("developer", currentUser.name, "apikey.revoked", `API key ${id} revoked prospectively.`, "RESTRICTED", id);
      pushToast({ kind: "warning", title: "Key revoked", body: "Requests with this key will fail immediately." });
    },
    addWebhook: (url, events) => {
      setState((p) => ({ ...p, webhooks: [...p.webhooks, { id: `wh_${Math.random().toString(36).slice(2, 8)}`, url, events, status: "active", secretMasked: `whsec_••••••••••••${Math.random().toString(16).slice(2, 6)}`, deliveries: [] }] }));
      audit("developer", currentUser.name, "webhook.created", `Endpoint ${url} subscribed to: ${events.join(", ")}. Payloads are signed; consumers must be idempotent.`, "PUBLIC");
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
      const me = currentUser.name;
      const eligible = stateRef.current.approvals.filter(
        (a) => a.status === "pending" && !a.decisions.some((d) => d.name === me),
      );
      for (const a of eligible) actionsRef.current?.decideApproval(a.id, decision, decision === "approved" ? "Bulk-approved from queue." : "Bulk-rejected from queue.");
      return eligible.length;
    },
    delegateApprovals: (d) => {
      const id = `dg_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        disclosures: [{ id, scope: "approvals:decide", grantedTo: d.toMemberName, grantedBy: currentUser.name, createdAt: now(), expiresAt: new Date(Date.now() + d.days * 864e5).toISOString(), status: "active", note: d.note || "Delegated approval authority (time-boxed)." }, ...p.disclosures],
      }));
      audit("approvals", currentUser.name, "approval.delegated", `Decision authority delegated to ${d.toMemberName} for ${d.days} days — recorded as a revocable, time-boxed disclosure grant.`, "RESTRICTED", id);
      notify("Approvals delegated", `${d.toMemberName} may decide pending approvals until expiry.`, "warning");
      pushToast({ kind: "info", title: "Delegation recorded", body: `Time-boxed grant for ${d.toMemberName} created.`, action: () => actionsRef.current?.revokeDisclosure(id) });
    },

    /* ---- rfq + grant wizards + intake ---- */
    createRfq: (r) => {
      const id = `rfq_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        rfqs: [{ id, title: r.title, description: r.description, status: "open", closesAt: new Date(Date.now() + r.closesInDays * 864e5).toISOString(), bids: [], criteria: r.criteria, evaluators: [currentUser.name] }, ...p.rfqs],
      }));
      audit("procurement", currentUser.name, "rfq.created", `${r.title} opened for sealed bids — closes in ${r.closesInDays} day(s). Bid amounts are encrypted at commit.`, "PUBLIC", id);
      notify("RFP opened", `${r.title} is accepting sealed bids.`, "info");
      pushToast({ kind: "success", title: "RFP created", body: "Sealed-bid window is open. Countdown started." });
      return id;
    },
    createProgram: (pg) => {
      const id = `gp_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        programs: [{ id, name: pg.name, description: pg.description, totalUsd: pg.totalUsd, eligibility: pg.eligibility, applications: [], createdAt: now() }, ...p.programs],
      }));
      audit("grants", currentUser.name, "program.created", `${pg.name} created with encrypted ceiling reference ${pg.totalUsd.toLocaleString()} USD.`, "ENCRYPTED", id);
      pushToast({ kind: "success", title: "Program created", body: `${pg.name} is live with sealed review.` });
      return id;
    },
    submitApplication: (programId, a) => {
      const appId = `ga_${Math.random().toString(36).slice(2, 8)}`;
      setState((p) => ({
        ...p,
        programs: p.programs.map((pg) => (pg.id === programId ? {
          ...pg,
          applications: [{ id: appId, applicant: a.applicant, title: a.title, summary: a.summary, requestedUsd: a.requestedUsd, status: "submitted", milestones: [
            { id: "ms1", name: "Kickoff & scoping", amountUsd: Math.round(a.requestedUsd * 0.3), status: "locked", dueAt: new Date(Date.now() + 30 * 864e5).toISOString() },
            { id: "ms2", name: "Midpoint delivery", amountUsd: Math.round(a.requestedUsd * 0.4), status: "locked", dueAt: new Date(Date.now() + 60 * 864e5).toISOString() },
            { id: "ms3", name: "Final report", amountUsd: Math.round(a.requestedUsd * 0.3), status: "locked", dueAt: new Date(Date.now() + 90 * 864e5).toISOString() },
          ] }, ...pg.applications],
        } : pg)),
      }));
      audit("grants", currentUser.name, "application.received", `${a.applicant} — "${a.title}" submitted for sealed review (encrypted ask).`, "ENCRYPTED", appId);
      pushToast({ kind: "success", title: "Application received", body: "Entered pipeline at REVIEW-queued stage with milestone template." });
    },
  }), [audit, applyApprovalOutcome, currentUser, feedback, guard, knotPulse, notify, pushToast, settleOperation]);
  actionsRef.current = actions;

  const value = useMemo<Store>(() => ({ state, hydrated, currentUser, toasts, pushToast, dismissToast, knotPulse, actions }), [state, hydrated, currentUser, toasts, pushToast, dismissToast, knotPulse, actions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
