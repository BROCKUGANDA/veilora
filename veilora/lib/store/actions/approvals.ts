/* Approval engine + generic operation settlement pipeline. Pure single-commit state transitions. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions } from "../types";
import type { ApprovalRequest, OpState, Role } from "../../types";
import { can } from "../../rbac";
import { canTransition } from "../../domain/stateMachine";
import { simRef } from "../../simcrypto";

/** Simulated settlement for financial operations: APPROVED → SUBMITTED → CONFIRMED → SETTLED (timers registered & state-checked). */
export function settleOperation(ctx: ActionCtx, opId: string, txRef: string): boolean {
  const op0 = ctx.getState().operations.find((o) => o.id === opId);
  if (!op0 || !canTransition(op0.state, "SUBMITTED")) return false;
  ctx.commit((p) => ({
    ...p,
    operations: p.operations.map((o) => (o.id === opId ? { ...o, state: "SUBMITTED", txRef, updatedAt: nowIso() } : o)),
  }));
  ctx.audit("settlement", "System", "operation.submitted", `Operation ${opId} submitted for settlement (SIMULATED reference ${txRef}).`, "PUBLIC", txRef);
  ctx.timers.after(`settle-${opId}-c`, 1300, () => {
    const op = ctx.getState().operations.find((o) => o.id === opId);
    if (op?.state !== "SUBMITTED") return;
    ctx.commit((p) => ({
      ...p,
      operations: p.operations.map((o) => (o.id === opId ? { ...o, state: "CONFIRMED", updatedAt: nowIso() } : o)),
    }));
    ctx.audit("settlement", "System", "operation.confirmed", `Operation ${opId} confirmed by the network (simulated).`, "PUBLIC", txRef);
  });
  ctx.timers.after(`settle-${opId}-s`, 2800, () => {
    const op = ctx.getState().operations.find((o) => o.id === opId);
    if (op?.state !== "CONFIRMED") return;
    ctx.commit((p) => ({
      ...p,
      operations: p.operations.map((o) => (o.id === opId ? { ...o, state: "SETTLED", updatedAt: nowIso() } : o)),
    }));
    ctx.audit("settlement", "System", "operation.settled", `Operation ${opId} settled and reconciled (simulated).`, "PUBLIC", txRef);
  });
  return true;
}

/** Applies a finalized approval decision to all linked modules in ONE pure commit; post-commit side effects are scheduled after. */
export function applyApprovalOutcome(ctx: ActionCtx, req: ApprovalRequest, outcome: "approved" | "rejected"): void {
  const approved = outcome === "approved";
  const at = nowIso();
  const effects: string[] = [];

  ctx.commit((p) => {
    const next = { ...p };

    if (req.module === "payroll") {
      next.batches = next.batches.map((b) =>
        b.id === req.opId
          ? {
              ...b,
              state: approved ? "APPROVED" : "CANCELLED",
              history: [
                ...b.history,
                {
                  at,
                  state: (approved ? "APPROVED" : "CANCELLED") as OpState,
                  note: approved ? "2-of-2 officer approvals collected" : "Approval rejected — batch cancelled",
                },
              ],
            }
          : b,
      );
    }

    if (req.module === "treasury") {
      next.operations = next.operations.map((o) =>
        o.id === req.opId ? { ...o, state: approved ? "APPROVED" : "CANCELLED", updatedAt: at } : o,
      );
      if (approved) effects.push(req.opId);
    }

    if (req.module === "agents") {
      const op = next.operations.find((o) => o.id === req.opId);
      if (op) {
        next.operations = next.operations.map((o) =>
          o.id === op.id ? { ...o, state: approved ? "APPROVED" : "CANCELLED", updatedAt: at } : o,
        );
        const execId = op.executionId;
        next.agents = next.agents.map((a) => {
          if (op.agentId && a.id !== op.agentId) return a;
          if (!execId || !a.executions.some((e) => e.id === execId)) return a;
          return {
            ...a,
            spentUsd: approved ? a.spentUsd + (op.amountUsd ?? 0) : a.spentUsd,
            executions: a.executions.map((e) =>
              e.id === execId
                ? {
                    ...e,
                    state: approved ? "executed" : "rejected",
                    detail: approved
                      ? `${e.detail} Approved by 2-of-2 officers; executed within mandate.`
                      : `${e.detail} Rejected by officer.`,
                    txRef: approved ? simRef(e.id) : undefined,
                    at,
                  }
                : e,
            ),
          };
        });
      } else {
        next.agents = next.agents.map((a) => ({
          ...a,
          executions: a.executions.map((e) =>
            e.id === req.opId
              ? {
                  ...e,
                  state: approved ? "executed" : "rejected",
                  detail: approved ? `${e.detail} Approved by 2-of-2 officers; executed within mandate.` : `${e.detail} Rejected by officer.`,
                  txRef: approved ? simRef(e.id) : undefined,
                  at,
                }
              : e,
          ),
        }));
      }
      if (approved) effects.push(req.opId);
    }

    if (req.module === "grants") {
      const milestoneId = req.opId.replace(/^op_/, "");
      const op = next.operations.find((o) => o.id === req.opId);
      next.operations = next.operations.map((o) =>
        o.id === req.opId ? { ...o, state: approved ? "APPROVED" : "CANCELLED", updatedAt: at } : o,
      );
      next.programs = next.programs.map((prog) => ({
        ...prog,
        applications: prog.applications.map((app) => ({
          ...app,
          milestones: app.milestones.map((m) =>
            m.id === milestoneId
              ? { ...m, status: approved ? "disbursed" : m.status === "disbursed" ? "disbursed" : "ready" }
              : m,
          ),
        })),
      }));
      if (approved && op) {
        next.budgets = next.budgets.map((b) =>
          b.id === "b2" ? { ...b, spentUsd: b.spentUsd + (op.amountUsd ?? 0) } : b,
        );
        effects.push(req.opId);
      }
    }

    return next;
  });

  for (const opId of effects) settleOperation(ctx, opId, simRef(opId));
}

function activeDelegationFor(state: ReturnType<ActionCtx["getState"]>, memberId: string) {
  const nowMs = Date.now();
  return state.delegations.find(
    (d) => d.active && d.toMemberId === memberId && new Date(d.expiresAt).getTime() > nowMs,
  );
}

function reEvaluateApprovalsForMember(ctx: ActionCtx, memberId: string): number {
  const state = ctx.getState();
  let changedCount = 0;
  const nextApprovals: ApprovalRequest[] = state.approvals.map((a) => {
    if (a.status !== "pending") return a;
    const filtered = a.decisions.filter((d) => {
      if (d.memberId !== memberId) return true;
      const m = state.members.find((x) => x.id === memberId);
      return Boolean(m && m.status === "active" && can(m.role, "act:approval.decide"));
    });
    if (filtered.length !== a.decisions.length) {
      changedCount += 1;
      return { ...a, decisions: filtered };
    }
    return a;
  });
  if (changedCount > 0) {
    ctx.commit((p) => ({ ...p, approvals: nextApprovals }));
    ctx.audit(
      "approvals",
      "Policy engine",
      "approval.re-evaluated",
      `${changedCount} pending approval request(s) re-evaluated after membership change — revoked decisions were removed.`,
      "RESTRICTED",
    );
  }
  return changedCount;
}

export { reEvaluateApprovalsForMember };

export function createApprovalsActions(ctx: ActionCtx): Pick<Actions, "decideApproval" | "bulkDecide" | "delegateApprovals" | "revokeDelegation"> {
  const decideApproval: Actions["decideApproval"] = (id, decision, reason) => {
    const u = ctx.currentUser();
    const state = ctx.getState();
    const delegation = activeDelegationFor(state, u.id);
    const canDirect = can(u.role, "act:approval.decide");
    if (!canDirect && !delegation) {
      ctx.toast({ kind: "critical", title: "Not authorized", body: `${u.role} cannot decide approval requests.` });
      ctx.audit("security", u.name, "action.denied", `Role ${u.role} attempted act:approval.decide — blocked by RBAC.`, "RESTRICTED", id);
      return;
    }
    if (!ctx.guard()) return;
    if (!ctx.inflight.begin(`decide-${id}`)) return;
    try {
      const req = ctx.getState().approvals.find((a) => a.id === id);
      if (!req) return;
      if (req.status === "pending" && req.expiresAt && Date.now() > new Date(req.expiresAt).getTime()) {
        const at = nowIso();
        const linkedOp = ctx.getState().operations.find((o) => o.id === req.opId && o.state === "PENDING_APPROVAL");
        const expiredExecId = linkedOp?.module === "agents" ? linkedOp.executionId : undefined;
        ctx.commit((p) => ({
          ...p,
          approvals: p.approvals.map((a) => (a.id === id ? { ...a, status: "expired" as const } : a)),
          batches: p.batches.map((b) =>
            b.id === req.opId && b.state === "PENDING_APPROVAL"
              ? { ...b, state: "EXPIRED" as OpState, history: [...b.history, { at, state: "EXPIRED" as OpState, note: "Approval window elapsed (72h) — batch expired. Create a fresh batch to retry." }] }
              : b,
          ),
          operations: p.operations.map((o) =>
            o.id === req.opId && o.state === "PENDING_APPROVAL" ? { ...o, state: "EXPIRED" as OpState, updatedAt: at } : o,
          ),
          agents: expiredExecId
            ? p.agents.map((a) => ({
                ...a,
                executions: a.executions.map((e) =>
                  e.id === expiredExecId && e.state === "awaiting_approval"
                    ? { ...e, state: "rejected" as const, detail: "Approval window elapsed — execution expired.", at }
                    : e,
                ),
              }))
            : p.agents,
        }));
        ctx.audit("approvals", "Policy engine", "approval.expired", `Approval request ${id} expired before decision — linked operation expired.`, "PUBLIC", id);
        ctx.toast({ kind: "warning", title: "Request expired", body: "The approval window elapsed — the linked operation was expired." });
        return;
      }
      if (req.status !== "pending") return;
      if (req.decisions.some((d) => d.memberId === u.id)) {
        ctx.toast({ kind: "warning", title: "Already decided", body: "You already recorded a decision on this request." });
        return;
      }
      const delegator = delegation ? ctx.getState().members.find((m) => m.id === delegation.fromMemberId) : undefined;
      const trimmed = (reason ?? "").slice(0, 280);
      const record = {
        memberId: u.id,
        name: u.name,
        role: u.role as Role,
        decision,
        at: nowIso(),
        onBehalfOf: delegator ? delegator.name : undefined,
      };
      const decisions = [...req.decisions, record];
      const approvalsCount = decisions.filter((d) => d.decision === "approved").length;
      const rejected = decisions.some((d) => d.decision === "rejected");
      const status: ApprovalRequest["status"] = rejected ? "rejected" : approvalsCount >= req.requiredCount ? "approved" : "pending";

      ctx.commit((p) => ({
        ...p,
        approvals: p.approvals.map((a) => (a.id === id ? { ...a, decisions, status } : a)),
      }));
      ctx.audit("approvals", u.name, `approval.${decision}`, `${req.title} — ${decision}${delegator ? ` (on behalf of ${delegator.name})` : ""}${trimmed ? `: ${trimmed}` : ""}.`, "PUBLIC", id);
      ctx.notify(`Approval ${decision}`, req.title, decision === "approved" ? "success" : "critical");

      if (status !== "pending") applyApprovalOutcome(ctx, req, rejected ? "rejected" : "approved");
      ctx.toast({
        kind: decision === "approved" ? "success" : "critical",
        title: `Decision recorded: ${decision}`,
        body: rejected ? "Linked operation cancelled." : status === "approved" ? "Threshold met — operation authorized." : "Awaiting remaining approvals.",
      });
      ctx.knotPulse(decision === "approved" ? 1 : 0.5);
      ctx.feedback(decision === "approved" ? "success" : "critical");
    } finally {
      ctx.inflight.end(`decide-${id}`);
    }
  };

  const bulkDecide: Actions["bulkDecide"] = (decision) => {
    const u = ctx.currentUser();
    const state = ctx.getState();
    const delegation = activeDelegationFor(state, u.id);
    if (!can(u.role, "act:approval.decide") && !delegation) {
      ctx.toast({ kind: "critical", title: "Not authorized", body: `${u.role} cannot decide approval requests.` });
      return 0;
    }
    const eligible = state.approvals.filter(
      (a) => a.status === "pending" && !a.decisions.some((d) => d.memberId === u.id),
    );
    let count = 0;
    for (const a of eligible) {
      ctx.getActions()?.decideApproval(a.id, decision, decision === "approved" ? "Bulk-approved from the queue." : "Bulk-rejected from the queue.");
      count += 1;
    }
    return count;
  };

  const delegateApprovals: Actions["delegateApprovals"] = (d) => {
    if (!ctx.requirePerm("act:approval.decide")) return;
    const state = ctx.getState();
    const u = ctx.currentUser();
    const daysRaw = Number(d.days);
    const days = Math.min(90, Math.max(1, Number.isFinite(daysRaw) ? Math.floor(daysRaw) : 1));
    const target = d.toMemberId
      ? state.members.find((m) => m.id === d.toMemberId && m.status === "active")
      : state.members.find((m) => m.status === "active" && m.name.toLowerCase() === (d.toMemberName ?? "").trim().toLowerCase());
    if (!target) {
      ctx.toast({ kind: "critical", title: "Delegation blocked", body: "Choose an active member to delegate to." });
      return;
    }
    if (target.id === u.id) {
      ctx.toast({ kind: "warning", title: "Delegation blocked", body: "You cannot delegate approvals to yourself." });
      return;
    }
    if (state.delegations.some((x) => x.active && x.fromMemberId === u.id && x.toMemberId === target.id && new Date(x.expiresAt).getTime() > Date.now())) {
      ctx.toast({ kind: "warning", title: "Already delegated", body: `${target.name} already has active delegated approval authority from you.` });
      return;
    }
    const id = rid("del");
    const delegation = {
      id,
      fromMemberId: u.id,
      toMemberId: target.id,
      note: (d.note || "Delegated approval authority (time-boxed).").slice(0, 200),
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + days * 864e5).toISOString(),
      active: true,
    };
    ctx.commit((p) => ({ ...p, delegations: [delegation, ...p.delegations] }));
    ctx.audit("approvals", u.name, "approval.delegated", `Decision authority delegated to ${target.name} for ${days} days.`, "RESTRICTED", id);
    ctx.notify("Approvals delegated", `${target.name} may decide pending approvals until ${new Date(delegation.expiresAt).toLocaleDateString()}.`, "warning");
    ctx.toast({ kind: "info", title: "Delegation recorded", body: `Time-boxed delegation to ${target.name} (${days} day${days === 1 ? "" : "s"}).`, action: () => ctx.getActions()?.revokeDelegation(id) });
  };

  const revokeDelegation: Actions["revokeDelegation"] = (id) => {
    const state = ctx.getState();
    const u = ctx.currentUser();
    const del = state.delegations.find((d) => d.id === id);
    if (!del) return;
    if (del.fromMemberId !== u.id && !can(u.role, "act:approval.decide")) {
      ctx.toast({ kind: "critical", title: "Not authorized", body: "Only the delegator can revoke this delegation." });
      return;
    }
    ctx.commit((p) => ({ ...p, delegations: p.delegations.map((d) => (d.id === id ? { ...d, active: false } : d)) }));
    ctx.audit("approvals", u.name, "approval.delegation_revoked", `Delegation ${id} revoked prospectively.`, "RESTRICTED", id);
    ctx.toast({ kind: "info", title: "Delegation revoked", body: "Future delegated decisions are blocked." });
  };

  return { decideApproval, bulkDecide, delegateApprovals, revokeDelegation };
}
