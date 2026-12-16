/* Action context: synchronous commits, permission + emergency guards, audit/toast/notify helpers.
   Slices depend only on this interface (no React imports) so they are unit-testable in Node. */
import type { AppState } from "./schema";
import type { Actions, DemoRun } from "./types";
import type { Classification, Notif, ToastMsg } from "../types";
import type { Perm } from "../rbac";
import { can } from "../rbac";
import type { InFlight, SafeTimers } from "../hardening";
import type { Member } from "../types";

export const nowIso = (): string => new Date().toISOString();
export const rid = (prefix: string): string => `${prefix}_${Math.random().toString(36).slice(2, 9)}`;

export interface ActionCtx {
  getState(): AppState;
  /** Synchronous commit: updates stateRef immediately so guards see the new state within the same tick. */
  commit(updater: (state: AppState) => AppState): void;
  currentUser(): Member;
  audit(module: string, actor: string, action: string, detail: string, classification?: Classification, ref?: string): void;
  toast(t: Omit<ToastMsg, "id"> & { action?: () => void }): void;
  notify(title: string, body: string, kind: Notif["kind"]): void;
  /** Checks RBAC permission for the current persona; on denial toasts + audits `action.denied`. */
  requirePerm(perm: Perm): boolean;
  canDo(perm: Perm): boolean;
  /** Emergency pause + active-member guard. On block toasts + audits. */
  guard(): boolean;
  inflight: InFlight;
  timers: SafeTimers;
  knotPulse(strength?: number): void;
  feedback(kind: ToastMsg["kind"]): void;
  getActions(): Actions | null;
  setDemoRun(updater: (prev: DemoRun) => DemoRun): void;
  resetDemoRun(): void;
  syncPersona(memberId: string): void;
  clearPersisted(): void;
}

export function makeRequirePerm(ctx: Pick<ActionCtx, "currentUser" | "audit" | "toast">): (perm: Perm) => boolean {
  return (perm: Perm): boolean => {
    const u = ctx.currentUser();
    if (can(u.role, perm)) return true;
    ctx.toast({ kind: "critical", title: "Not authorized", body: `${u.role} does not have permission for this action.` });
    ctx.audit("security", u.name, "action.denied", `Role ${u.role} attempted ${perm} — blocked by RBAC.`, "RESTRICTED");
    return false;
  };
}

export function makeGuard(ctx: Pick<ActionCtx, "getState" | "currentUser" | "audit" | "toast">): () => boolean {
  return (): boolean => {
    const state = ctx.getState();
    if (state.emergencyPaused) {
      ctx.toast({ kind: "critical", title: "Operations paused", body: "Emergency pause is active. Financial operations are blocked until security review completes." });
      return false;
    }
    const u = ctx.currentUser();
    if (u.status !== "active") {
      ctx.toast({ kind: "critical", title: "Account inactive", body: `${u.name} is ${u.status} — actions are blocked.` });
      return false;
    }
    return true;
  };
}
