/* Node test harness for the sandbox store slices: real ActionCtx + no React. */
import { can } from "../../lib/rbac";
import { InFlight, SafeTimers } from "../../lib/hardening";
import type { Classification, Notif, ToastMsg } from "../../lib/types";
import { seedState, type AppState } from "../../lib/store/schema";
import { makeGuard, makeRequirePerm, nowIso, rid, type ActionCtx } from "../../lib/store/context";
import { freshDemoRun, type Actions, type DemoRun } from "../../lib/store/types";
import { createIdentityActions } from "../../lib/store/actions/identity";
import { createPayrollActions } from "../../lib/store/actions/payroll";
import { createApprovalsActions } from "../../lib/store/actions/approvals";
import { createTreasuryActions } from "../../lib/store/actions/treasury";
import { createGrantsActions } from "../../lib/store/actions/grants";
import { createProcurementActions } from "../../lib/store/actions/procurement";
import { createAgentsActions } from "../../lib/store/actions/agents";
import { createOrganizationActions } from "../../lib/store/actions/organization";
import { createDeveloperActions } from "../../lib/store/actions/developer";
import { createDemoActions } from "../../lib/store/actions/demo";

export interface Harness {
  ctx: ActionCtx;
  actions: Actions;
  getState: () => AppState;
  toasts: (Omit<ToastMsg, "id"> & { action?: () => void })[];
  switchUser: (memberId: string) => void;
  cleanup: () => void;
}

export function createHarness(initial?: AppState): Harness {
  let state: AppState = initial ?? seedState();
  let demoRun: DemoRun = freshDemoRun();
  const toasts: (Omit<ToastMsg, "id"> & { action?: () => void })[] = [];
  const timers = new SafeTimers();
  const inflight = new InFlight();

  const commit = (updater: (prev: AppState) => AppState) => {
    state = updater(state);
  };

  const currentUser = () =>
    state.members.find((m) => m.id === state.personaId) ??
    state.members.find((m) => m.id === "m1") ??
    state.members[0];

  const audit = (module: string, actor: string, action: string, detail: string, classification: Classification = "PUBLIC", ref?: string) => {
    commit((p) => ({
      ...p,
      audit: [{ id: rid("au"), at: nowIso(), module, actor, action, detail, classification, ref }, ...p.audit].slice(0, 500),
    }));
  };

  const toast = (t: Omit<ToastMsg, "id"> & { action?: () => void }) => { toasts.push(t); };

  const notify = (title: string, body: string, kind: Notif["kind"]) => {
    commit((p) => ({
      ...p,
      notifs: [{ id: rid("n"), at: nowIso(), title, body, kind, read: false }, ...p.notifs].slice(0, 60),
    }));
  };

  const requirePerm = makeRequirePerm({ currentUser, audit, toast });
  const guard = makeGuard({ getState: () => state, currentUser, audit, toast });

  let actionsRef: Actions | null = null;

  const ctx: ActionCtx = {
    getState: () => state,
    commit,
    currentUser,
    audit,
    toast,
    notify,
    requirePerm,
    canDo: (perm) => can(currentUser().role, perm),
    guard,
    inflight,
    timers,
    knotPulse: () => undefined,
    feedback: () => undefined,
    getActions: () => actionsRef,
    setDemoRun: (updater) => { demoRun = updater(demoRun); },
    resetDemoRun: () => { demoRun = freshDemoRun(); },
    syncPersona: () => undefined,
    clearPersisted: () => undefined,
  };

  const actions: Actions = {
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
  };
  actionsRef = actions;

  return {
    ctx,
    actions,
    getState: () => state,
    toasts,
    switchUser: (memberId: string) => {
      if (!state.members.some((m) => m.id === memberId)) throw new Error(`Unknown member ${memberId}`);
      commit((p) => ({ ...p, personaId: memberId }));
    },
    cleanup: () => { timers.clearAll(); inflight.clear(); },
  };
}
