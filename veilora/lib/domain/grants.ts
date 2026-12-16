/* Pure grant domain helpers: remaining program budget and milestone gating. */
import type { GrantApplication, GrantProgram, Milestone } from "../types";

export function allocatedExcluding(program: GrantProgram, excludeAppId?: string): number {
  return program.applications
    .filter((a) => a.id !== excludeAppId && a.status === "approved")
    .reduce((sum, a) => sum + (a.allocatedUsd ?? a.requestedUsd), 0);
}

/** Remaining program ceiling excluding the current application, so an approval is never double-counted. */
export function remainingProgramBudget(program: GrantProgram, excludeAppId?: string): number {
  return Math.max(0, program.totalUsd - allocatedExcluding(program, excludeAppId));
}

export function remainingProgramBudgetExcluding(program: GrantProgram, amountUsd: number): number {
  const committed = program.applications
    .filter((a) => a.status === "approved")
    .reduce((sum, a) => sum + (a.allocatedUsd ?? a.requestedUsd), 0);
  return Math.max(0, program.totalUsd - committed - amountUsd);
}

export function canApproveApplication(program: GrantProgram, app: GrantApplication): boolean {
  return app.requestedUsd <= remainingProgramBudget(program, app.id);
}

export function canDisburseMilestone(milestone: Milestone): boolean {
  return milestone.status === "ready";
}

const APPLICATION_TRANSITIONS: Record<GrantApplication["status"], GrantApplication["status"][]> = {
  submitted: ["review", "approved", "rejected"],
  review: ["approved", "rejected"],
  approved: [],
  rejected: [],
};

export function canSetApplicationStatus(from: GrantApplication["status"], to: GrantApplication["status"]): boolean {
  return APPLICATION_TRANSITIONS[from]?.includes(to) ?? false;
}
