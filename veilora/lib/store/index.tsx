"use client";
/* ============================================================================
   VEILORA WorkspaceProvider — SANDBOX EDITION
   ----------------------------------------------------------------------------
   Slices + domain modules own every state transition; this provider owns
   persistence (versioned v2 schema, corrupt-safe), timers, the approval expiry
   sweep, cross-tab sync, preferences, and the React context surface.
   ============================================================================ */
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from "react";
import * as D from "../data";
import type { Classification, Member, Notif, OpState, ToastMsg } from "../types";
import { useAuthOptional } from "../auth";
import { capList, InFlight, SafeTimers } from "../hardening";
import { seedState, parsePersisted, serializeState, STORAGE_KEY, LEGACY_STORAGE_KEY, type AppState } from "./schema";
import { makeGuard, makeRequirePerm, nowIso, type ActionCtx } from "./context";
import { can } from "../rbac";
import { freshDemoRun, type Actions, type DemoRun, type Store } from "./types";
import { createIdentityActions } from "./actions/identity";
import { createPayrollActions } from "./actions/payroll";
import { createApprovalsActions } from "./actions/approvals";
import { createTreasuryActions } from "./actions/treasury";
import { createGrantsActions } from "./actions/grants";
import { createProcurementActions } from "./actions/procurement";
import { createAgentsActions } from "./actions/agents";
import { createOrganizationActions } from "./actions/organization";
import { createDeveloperActions } from "./actions/developer";
import { createDemoActions } from "./actions/demo";
import { rid } from "./context";

const Ctx = createContext<Store | null>(null);

export function useWorkspace(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useWorkspace outside provider");
  return s;
}

function resolveUser(state: AppState): Member {
  return (
    state.members.find((m) => m.id === state.personaId) ??
    state.members.find((m) => m.id === D.CURRENT_USER_ID) ??
    state.members[0]
  );
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const auth = useAuthOptional();
  const authRef = useRef(auth);
  authRef.current = auth;
  const sessionPersonaId = auth?.session?.personaId ?? null;

  const [state, setState] = useState<AppState>(seedState);
  const [hydrated, setHydrated] = useState(false);
  const [toasts, setToasts] = useState<(ToastMsg & { action?: () => void })[]>([]);
  const [demoRun, setDemoRun] = useState<DemoRun>(freshDemoRun);

  const stateRef = useRef(state);
  stateRef.current = state;
  const timers = useRef(new SafeTimers());
  const inflight = useRef(new InFlight());

  /* Synchronous commit: stateRef updates immediately so slices see new state in the same tick. */
  const commit = useCallback((updater: (prev: AppState) => AppState) => {
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  /* ---- hydration (versioned v2, corrupt-safe; legacy v1 discarded) ---- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = parsePersisted(raw);
      if (parsed) {
        stateRef.current = parsed;
        setState(parsed);
      } else if (raw) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      if (window.localStorage.getItem(LEGACY_STORAGE_KEY)) window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch { /* corrupted storage → fresh seed */ }
    setHydrated(true);
  }, []);

  /* ---- persistence (quota-safe) ---- */
  useEffect(() => {
    if (!hydrated) return;
    try { window.localStorage.setItem(STORAGE_KEY, serializeState(state)); } catch { /* quota — keep in memory */ }
  }, [state, hydrated]);

  /* ---- cross-tab sync ---- */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      const parsed = parsePersisted(e.newValue);
      if (!parsed) return;
      stateRef.current = parsed;
      setState(parsed);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  /* ---- demo session persona → workspace persona sync ---- */
  useEffect(() => {
    if (!hydrated || !sessionPersonaId) return;
    const cur = stateRef.current;
    if (cur.personaId === sessionPersonaId) return;
    if (!cur.members.some((m) => m.id === sessionPersonaId)) return;
    commit((p) => ({ ...p, personaId: sessionPersonaId }));
  }, [hydrated, sessionPersonaId, commit]);

  /* ---- unmount: every registered timer dies with the provider ---- */
  useEffect(() => () => { timers.current.clearAll(); inflight.current.clear(); }, []);

  /* ---- approval expiry sweep (native interval so resetWorkspace cannot kill it) ---- */
  const sweep = useCallback(() => {
    const p = stateRef.current;
    const expiredKeys = new Set<string>();
    const expiredExecIds = new Set<string>();
    const approvals = p.approvals.map((a) => {
      if (a.status === "pending" && a.expiresAt && Date.now() > new Date(a.expiresAt).getTime()) {
        expiredKeys.add(`${a.module}:${a.opId}`);
        return { ...a, status: "expired" as const };
      }
      return a;
    });
    if (expiredKeys.size === 0) return;
    const at = nowIso();
    const batches = p.batches.map((b) => {
      if (b.state === "PENDING_APPROVAL" && expiredKeys.has(`payroll:${b.id}`)) {
        return {
          ...b, state: "EXPIRED" as OpState,
          history: [...b.history, { at, state: "EXPIRED" as OpState, note: "Approval window elapsed (72h) — batch expired. Create a fresh batch to retry." }],
        };
      }
      return b;
    });
    const operations = p.operations.map((o) => {
      if (o.state === "PENDING_APPROVAL" && expiredKeys.has(`${o.module}:${o.id}`)) {
        if (o.module === "agents" && o.executionId) expiredExecIds.add(o.executionId);
        return { ...o, state: "EXPIRED" as OpState, updatedAt: at };
      }
      return o;
    });
    const agents = expiredExecIds.size === 0 ? p.agents : p.agents.map((a) => ({
      ...a,
      executions: a.executions.map((e) => (expiredExecIds.has(e.id) && e.state === "awaiting_approval"
        ? { ...e, state: "rejected" as const, detail: "Approval window elapsed — execution expired.", at }
        : e)),
    }));
    commit((prev) => ({ ...prev, approvals, batches, operations, agents }));
  }, [commit]);

  useEffect(() => {
    if (!hydrated) return;
    sweep();
    const iv = window.setInterval(sweep, 30_000);
    window.addEventListener("focus", sweep);
    return () => { window.clearInterval(iv); window.removeEventListener("focus", sweep); };
  }, [hydrated, sweep]);

  /* ---- toasts ---- */
  const pushToast = useCallback((t: Omit<ToastMsg, "id"> & { action?: () => void }) => {
    const id = rid("t");
    setToasts((prev) => capList([...prev, { ...t, id }], 4));
    timers.current.after(`toast-${id}`, 6400, () => setToasts((prev) => prev.filter((x) => x.id !== id)));
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((p) => p.filter((t) => t.id !== id)), []);

  const knotPulse = useCallback((strength = 1) => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("veilora:effect", { detail: { strength } }));
  }, []);

  const feedback = useCallback((kind: ToastMsg["kind"]) => {
    const { prefs } = stateRef.current;
    if (prefs.sound && typeof window !== "undefined") {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AC();
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = kind === "critical" ? 220 : kind === "warning" ? 330 : 523;
        g.gain.setValueAtTime(0.04, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
        o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.26);
      } catch { /* audio unavailable */ }
    }
    if (prefs.haptics && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(kind === "critical" ? [40, 60, 40] : 24);
    }
  }, []);

  const audit = useCallback((module: string, actor: string, action: string, detail: string, classification: Classification = "PUBLIC", ref?: string) => {
    commit((p) => ({
      ...p,
      audit: capList([{ id: rid("au"), at: nowIso(), module, actor, action, detail, classification, ref }, ...p.audit], 500),
    }));
  }, [commit]);

  const notify = useCallback((title: string, body: string, kind: Notif["kind"]) => {
    commit((p) => ({
      ...p,
      notifs: capList([{ id: rid("n"), at: nowIso(), title, body, kind, read: false }, ...p.notifs], 60),
    }));
  }, [commit]);

  const requirePerm = useMemo(
    () => makeRequirePerm({ currentUser: () => resolveUser(stateRef.current), audit, toast: pushToast }),
    [audit, pushToast],
  );
  const guard = useMemo(
    () => makeGuard({ getState: () => stateRef.current, currentUser: () => resolveUser(stateRef.current), audit, toast: pushToast }),
    [audit, pushToast],
  );

  const setDemoRunSafe = useCallback((updater: (prev: DemoRun) => DemoRun) => setDemoRun(updater), []);
  const resetDemoRun = useCallback(() => setDemoRun(freshDemoRun()), []);
  const syncPersona = useCallback((memberId: string) => { authRef.current?.setPersonaId(memberId); }, []);
  const clearPersisted = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch { /* ignore */ }
  }, []);

  const ctx = useMemo<ActionCtx>(() => ({
    getState: () => stateRef.current,
    commit,
    currentUser: () => resolveUser(stateRef.current),
    audit,
    toast: pushToast,
    notify,
    requirePerm,
    canDo: (perm) => can(resolveUser(stateRef.current).role, perm),
    guard,
    inflight: inflight.current,
    timers: timers.current,
    knotPulse,
    feedback,
    getActions: () => actionsRef.current,
    setDemoRun: setDemoRunSafe,
    resetDemoRun,
    syncPersona,
    clearPersisted,
  }), [commit, audit, pushToast, notify, requirePerm, guard, knotPulse, feedback, setDemoRunSafe, resetDemoRun, syncPersona, clearPersisted]);

  const actionsRef = useRef<Actions | null>(null);

  const actions = useMemo<Actions>(() => ({
    ...createIdentityActions(ctx),
    ...createPayrollActions(ctx),
    ...createApprovalsActions(ctx),
    ...createTreasuryActions(ctx),
    ...createGrantsActions(ctx),
    ...createProcurementActions(ctx),
    ...createAgentsActions(ctx),
    ...createOrganizationActions(ctx),
    ...createDeveloperActions(ctx),
    ...createDemoActions(ctx),
  }), [ctx]);
  actionsRef.current = actions;

  const currentUser = useMemo(() => resolveUser(state), [state]);

  const value = useMemo<Store>(() => ({
    state, hydrated, currentUser, toasts, demoRun,
    pushToast, dismissToast, knotPulse, actions,
  }), [state, hydrated, currentUser, toasts, demoRun, pushToast, dismissToast, knotPulse, actions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
