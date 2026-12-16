/* Grants slice: programs, sealed review, allocations, milestone disbursement via approval workflow. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions } from "../types";
import type { FinancialOperation } from "../../types";
import { idempotencyKey } from "../../simcrypto";
import { validateAmount, validateText } from "../../hardening";
import { canApproveApplication, canDisburseMilestone, canSetApplicationStatus, remainingProgramBudget } from "../../domain/grants";

export function createGrantsActions(ctx: ActionCtx): Pick<Actions,
  "reviewApplication" | "setApplicationStatus" | "disburseMilestone" | "createProgram" | "submitApplication"
> {
  const reviewApplication: Actions["reviewApplication"] = (programId, appId, score) => {
    if (!ctx.requirePerm("act:grants.review")) return;
    if (!ctx.guard()) return;
    const s = Math.max(0, Math.min(10, Math.round(score * 10) / 10));
    ctx.commit((p) => ({
      ...p,
      programs: p.programs.map((g) => (g.id === programId ? {
        ...g,
        applications: g.applications.map((a) => (a.id === appId ? { ...a, status: "review", score: s } : a)),
      } : g)),
    }));
    ctx.audit("grants", ctx.currentUser().name, "application.reviewed", `Application ${appId} scored ${s}/10 in sealed review.`, "RESTRICTED", appId);
    ctx.toast({ kind: "info", title: "Score recorded", body: `${s}/10 saved for ${appId}.` });
  };

  const setApplicationStatus: Actions["setApplicationStatus"] = (programId, appId, status) => {
    if (!ctx.requirePerm("act:grants.review")) return;
    if (!ctx.guard()) return;
    const prog = ctx.getState().programs.find((g) => g.id === programId);
    const app = prog?.applications.find((x) => x.id === appId);
    if (!prog || !app) return;
    if (!canSetApplicationStatus(app.status, status)) {
      ctx.toast({ kind: "warning", title: "Transition blocked", body: `Application is ${app.status} — cannot move to ${status}.` });
      return;
    }
    if (status === "approved" && !canApproveApplication(prog, app)) {
      ctx.toast({ kind: "critical", title: "Approval blocked", body: `Requested $${app.requestedUsd.toLocaleString()} exceeds the remaining program budget ($${remainingProgramBudget(prog, app.id).toLocaleString()} available).` });
      return;
    }
    ctx.commit((p) => ({
      ...p,
      programs: p.programs.map((g) => (g.id === programId ? {
        ...g,
        applications: g.applications.map((a) => (a.id === appId ? {
          ...a, status,
          allocationEncRef: status === "approved" ? a.allocationEncRef ?? rid("enc_alloc") : a.allocationEncRef,
          allocatedUsd: status === "approved" ? a.allocatedUsd ?? a.requestedUsd : a.allocatedUsd,
        } : a)),
      } : g)),
    }));
    ctx.audit("grants", ctx.currentUser().name, `application.${status}`, `Application ${appId} ${status}; encrypted allocation reference recorded.`, "ENCRYPTED", appId);
    ctx.toast({
      kind: status === "approved" ? "success" : status === "rejected" ? "warning" : "info",
      title: `Application ${status}`,
      body: status === "approved" ? "Encrypted allocation created with milestones." : undefined,
    });
  };

  const disburseMilestone: Actions["disburseMilestone"] = (programId, appId, milestoneId) => {
    if (!ctx.requirePerm("act:grants.disburse")) return;
    if (!ctx.guard()) return;
    if (!ctx.inflight.begin(`disburse-${milestoneId}`)) return;
    try {
      const st = ctx.getState();
      const prog = st.programs.find((g) => g.id === programId);
      const app = prog?.applications.find((a) => a.id === appId);
      const ms = app?.milestones.find((m) => m.id === milestoneId);
      if (!prog || !app || !ms) return;
      if (!canDisburseMilestone(ms)) {
        ctx.audit("grants", "Policy engine", "disbursement.blocked", `Milestone ${ms.name} is ${ms.status.toUpperCase()} — gating predicate not satisfied.`, "ENCRYPTED", milestoneId);
        ctx.toast({ kind: "critical", title: "Disbursement blocked", body: `Milestone is ${ms.status} — only READY milestones may be submitted for disbursement.` });
        return;
      }
      const opId = `op_${milestoneId}`;
      if (st.operations.some((o) => o.id === opId && !["SETTLED", "FAILED", "EXPIRED", "CANCELLED"].includes(o.state))) {
        ctx.toast({ kind: "warning", title: "Already pending", body: "This milestone already has an open disbursement request." });
        return;
      }
      const available = remainingProgramBudget(prog);
      if (ms.amountUsd > available) {
        ctx.toast({ kind: "critical", title: "Disbursement blocked", body: `Milestone $${ms.amountUsd.toLocaleString()} exceeds remaining program budget $${available.toLocaleString()}.` });
        return;
      }
      const u = ctx.currentUser();
      const aprId = rid("apr");
      const at = nowIso();
      const op: FinancialOperation = {
        id: opId, module: "grants", title: `Milestone disbursement — ${ms.name} (${app.applicant})`,
        encRef: rid("enc_op"), amountUsd: ms.amountUsd, state: "PENDING_APPROVAL", policyVersion: "grant-v1.4",
        idempotencyKey: idempotencyKey(), createdAt: at, updatedAt: at,
      };
      ctx.commit((p) => ({
        ...p,
        operations: [op, ...p.operations.filter((o) => o.id !== opId)],
        approvals: [{
          id: aprId, module: "grants", title: `Grant milestone disbursement — ${ms.name} (${app.applicant})`,
          context: `Milestone "${ms.name}" marked ready; disbursement of $${ms.amountUsd.toLocaleString()} requires 2-of-2 officer approval.`,
          requestedBy: `${u.name} (${u.role})`, requiredCount: 2, decisions: [], status: "pending",
          expiresAt: new Date(Date.now() + 72 * 3600e3).toISOString(), opId, createdAt: at,
        }, ...p.approvals],
      }));
      ctx.audit("grants", u.name, "milestone.disbursement_requested", `${ms.name} — $${ms.amountUsd.toLocaleString()} reference submitted for 2-of-2 approval (policy grant-v1.4).`, "PUBLIC", aprId);
      ctx.notify("Approval requested", `Grant milestone "${ms.name}" awaits 2-of-2 officer decisions.`, "info");
      ctx.toast({ kind: "info", title: "Disbursement requested", body: "2-of-2 officer approval required before funds are released." });
    } finally {
      ctx.inflight.end(`disburse-${milestoneId}`);
    }
  };

  const createProgram: Actions["createProgram"] = (pg) => {
    if (!ctx.requirePerm("act:grants.review")) return "";
    if (!ctx.guard()) return "";
    const vName = validateText(pg.name, "Program name", { min: 3, max: 100 });
    if (!vName.ok) { ctx.toast({ kind: "critical", title: "Program not created", body: vName.error }); return ""; }
    const vTotal = validateAmount(pg.totalUsd, "Program ceiling");
    if (!vTotal.ok) { ctx.toast({ kind: "critical", title: "Program not created", body: vTotal.error }); return ""; }
    const id = rid("gp");
    ctx.commit((p) => ({
      ...p,
      programs: [{ id, name: pg.name.trim(), description: pg.description, totalUsd: pg.totalUsd, eligibility: pg.eligibility, applications: [], createdAt: nowIso() }, ...p.programs],
    }));
    ctx.audit("grants", ctx.currentUser().name, "program.created", `${pg.name.trim()} created with ceiling reference $${pg.totalUsd.toLocaleString()}.`, "ENCRYPTED", id);
    ctx.toast({ kind: "success", title: "Program created", body: `${pg.name.trim()} is live with sealed review.` });
    return id;
  };

  const submitApplication: Actions["submitApplication"] = (programId, a) => {
    if (!ctx.requirePerm("act:grants.review")) return;
    if (!ctx.guard()) return;
    const prog = ctx.getState().programs.find((g) => g.id === programId);
    if (!prog) return;
    const vAmt = validateAmount(a.requestedUsd, "Requested amount", { max: prog.totalUsd });
    if (!vAmt.ok) { ctx.toast({ kind: "critical", title: "Application rejected", body: vAmt.error }); return; }
    if (!a.title || a.title.trim().length < 3) { ctx.toast({ kind: "critical", title: "Application rejected", body: "Proposal title must be at least 3 characters." }); return; }
    if (!a.applicant || a.applicant.trim().length < 2) { ctx.toast({ kind: "critical", title: "Application rejected", body: "Applicant name is required." }); return; }
    if (prog.applications.some((x) => x.title.toLowerCase() === a.title.trim().toLowerCase())) {
      ctx.toast({ kind: "warning", title: "Duplicate application", body: `An application titled "${a.title.trim()}" already exists in this program.` });
      return;
    }
    const appId = rid("ga");
    ctx.commit((p) => ({
      ...p,
      programs: p.programs.map((pg) => (pg.id === programId ? {
        ...pg,
        applications: [{
          id: appId, applicant: a.applicant.trim(), title: a.title.trim(), summary: a.summary || "—", requestedUsd: a.requestedUsd, status: "submitted",
          milestones: [
            { id: `${appId}_m1`, name: "Kickoff & scoping", amountUsd: Math.round(a.requestedUsd * 0.3), status: "locked", dueAt: new Date(Date.now() + 30 * 864e5).toISOString() },
            { id: `${appId}_m2`, name: "Midpoint delivery", amountUsd: Math.round(a.requestedUsd * 0.4), status: "locked", dueAt: new Date(Date.now() + 60 * 864e5).toISOString() },
            { id: `${appId}_m3`, name: "Final report", amountUsd: Math.round(a.requestedUsd * 0.3), status: "locked", dueAt: new Date(Date.now() + 90 * 864e5).toISOString() },
          ],
        }, ...pg.applications],
      } : pg)),
    }));
    ctx.audit("grants", ctx.currentUser().name, "application.received", `${a.applicant} — "${a.title.trim()}" submitted for sealed review.`, "ENCRYPTED", appId);
    ctx.toast({ kind: "success", title: "Application received", body: "Entered pipeline at SUBMITTED with milestone template." });
  };

  return { reviewApplication, setApplicationStatus, disburseMilestone, createProgram, submitApplication };
}
