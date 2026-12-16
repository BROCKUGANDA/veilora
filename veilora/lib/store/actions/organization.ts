/* Organization slice: membership, roles, suspends (with approval re-evaluation & last-owner guard), pause, reset. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions } from "../types";
import { seedState } from "../schema";
import type { Member, Role } from "../../types";
import { validateText } from "../../hardening";
import { reEvaluateApprovalsForMember } from "./approvals";

function activeOwners(members: Member[]): Member[] {
  return members.filter((m) => m.role === "Organization owner" && m.status === "active");
}

function isLastActiveOwner(members: Member[], target: Member): boolean {
  if (target.role !== "Organization owner" || target.status !== "active") return false;
  const owners = activeOwners(members);
  return owners.length <= 1 && owners.some((o) => o.id === target.id);
}

export function createOrganizationActions(ctx: ActionCtx): Pick<Actions,
  "inviteMember" | "setMemberRole" | "setMemberStatus" | "updateOrg" | "toggleEmergencyPause" | "resetWorkspace"
> {
  const inviteMember: Actions["inviteMember"] = (m) => {
    if (!ctx.requirePerm("act:org.invite")) return;
    const vName = validateText(m.name, "Name", { min: 2, max: 80 });
    if (!vName.ok) { ctx.toast({ kind: "critical", title: "Invitation blocked", body: vName.error }); return; }
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m.email.trim());
    if (!emailOk) { ctx.toast({ kind: "critical", title: "Invitation blocked", body: "Enter a valid email address." }); return; }
    if (ctx.getState().members.some((x) => x.email.toLowerCase() === m.email.trim().toLowerCase())) {
      ctx.toast({ kind: "warning", title: "Already a member", body: `${m.email.trim()} is already on the workspace.` });
      return;
    }
    const u = ctx.currentUser();
    ctx.commit((p) => ({
      ...p,
      members: [...p.members, {
        id: rid("m"), name: m.name.trim(), email: m.email.trim(), role: m.role,
        wallet: mockAddr(m.name), status: "invited", joinedAt: nowIso(),
      }],
    }));
    ctx.audit("organization", u.name, "member.invited", `${m.name.trim()} invited as ${m.role}.`, "PUBLIC");
    ctx.toast({ kind: "success", title: "Invitation sent", body: `${m.name.trim()} invited as ${m.role}.` });
  };

  const setMemberRole: Actions["setMemberRole"] = (id, role: Role) => {
    if (!ctx.requirePerm("act:org.manage")) return;
    const state = ctx.getState();
    const member = state.members.find((m) => m.id === id);
    if (!member) return;
    if (member.role === role) return;
    if (isLastActiveOwner(state.members, member)) {
      ctx.toast({ kind: "critical", title: "Role change blocked", body: "Cannot demote the last active organization owner." });
      return;
    }
    ctx.commit((p) => ({ ...p, members: p.members.map((m) => (m.id === id ? { ...m, role } : m)) }));
    ctx.audit("organization", ctx.currentUser().name, "role.changed", `${member.name} role → ${role}. Outstanding approvals re-evaluated against the new role.`, "PUBLIC", id);
    reEvaluateApprovalsForMember(ctx, id);
    ctx.toast({ kind: "info", title: "Role updated", body: `${member.name} is now ${role}.` });
  };

  const setMemberStatus: Actions["setMemberStatus"] = (id, status) => {
    if (!ctx.requirePerm("act:org.manage")) return;
    const state = ctx.getState();
    const member = state.members.find((m) => m.id === id);
    if (!member) return;
    if (member.status === status) return;
    if (status !== "active" && isLastActiveOwner(state.members, member)) {
      ctx.toast({ kind: "critical", title: "Action blocked", body: "Cannot suspend the last active organization owner." });
      return;
    }
    ctx.commit((p) => ({ ...p, members: p.members.map((m) => (m.id === id ? { ...m, status } : m)) }));
    const label = status === "suspended" ? "suspended" : status === "active" && member.status === "suspended" ? "reinstated" : status;
    ctx.audit("organization", ctx.currentUser().name, status === "suspended" ? "member.suspended" : "member.reinstated", `${member.name} ${label}. Future access ${status === "suspended" ? "revoked; outstanding approvals re-evaluated" : "restored"}.`, "RESTRICTED", id);
    if (status !== "active") reEvaluateApprovalsForMember(ctx, id);
    ctx.toast({
      kind: status === "suspended" ? "warning" : "success",
      title: status === "suspended" ? "Member suspended" : "Member reinstated",
      body: status === "suspended" ? "Prospective access revoked; prior decrypts cannot be recalled." : undefined,
    });
  };

  const updateOrg: Actions["updateOrg"] = (patch) => {
    if (!ctx.requirePerm("act:org.manage")) return;
    // mfaEnabled/sessionTimeoutMin are dead demo fields — do not mutate them from the UI.
    const allowed: Partial<AppStateLike> = {};
    if (patch.name !== undefined) allowed.name = patch.name;
    if (patch.legalName !== undefined) allowed.legalName = patch.legalName;
    if (patch.type !== undefined) allowed.type = patch.type;
    if (patch.parent !== undefined) allowed.parent = patch.parent;
    if (Object.keys(allowed).length === 0) return;
    const keys = Object.keys(allowed).join(", ");
    ctx.commit((p) => ({ ...p, org: { ...p.org, ...allowed } }));
    ctx.audit("organization", ctx.currentUser().name, "org.updated", `Settings updated: ${keys}.`, "PUBLIC");
  };

  const toggleEmergencyPause: Actions["toggleEmergencyPause"] = () => {
    if (!ctx.requirePerm("act:security.pause")) return;
    const next = !ctx.getState().emergencyPaused;
    ctx.commit((p) => ({ ...p, emergencyPaused: next }));
    ctx.audit("security", ctx.currentUser().name, next ? "emergency.pause" : "emergency.resume", next ? "Emergency pause ENGAGED — all financial operations blocked pending security review." : "Emergency pause lifted after review.", "RESTRICTED");
    ctx.notify(next ? "Emergency pause engaged" : "Pause lifted", next ? "All confidential operations are blocked." : "Operations may resume.", next ? "critical" : "success");
    ctx.toast({ kind: next ? "critical" : "success", title: next ? "Emergency pause engaged" : "Pause lifted", body: next ? "Every financial operation is blocked." : "Welcome back." });
  };

  const resetWorkspace: Actions["resetWorkspace"] = () => {
    if (!ctx.requirePerm("act:org.manage")) return;
    ctx.timers.clearAll(); // settlement/toast timers only — the approval expiry sweep is owned by the provider and survives reset
    ctx.inflight.clear();
    ctx.resetDemoRun();
    ctx.clearPersisted();
    ctx.commit(() => seedState());
    ctx.toast({ kind: "info", title: "Workspace reset", body: "Demo data restored to seed state." });
  };

  return { inviteMember, setMemberRole, setMemberStatus, updateOrg, toggleEmergencyPause, resetWorkspace };
}

type AppStateLike = ReturnType<ActionCtx["getState"]>["org"];

function mockAddr(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  let out = "0x";
  for (let i = 0; i < 5; i++) {
    h = Math.imul(h ^ (i + 0x9e37), 0x85ebca6b) >>> 0;
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, 42);
}
