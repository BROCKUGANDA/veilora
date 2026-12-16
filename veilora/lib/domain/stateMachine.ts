/* Strict financial operation state machine. Same-state is NOT a valid transition. */
import type { OpState } from "../types";

export const OP_TRANSITIONS: Record<OpState, OpState[]> = {
  DRAFT: ["VALIDATING", "CANCELLED"],
  VALIDATING: ["ENCRYPTING", "READY_FOR_APPROVAL", "FAILED", "CANCELLED"],
  ENCRYPTING: ["READY_FOR_APPROVAL", "FAILED", "CANCELLED"],
  READY_FOR_APPROVAL: ["PENDING_APPROVAL", "CANCELLED"],
  PENDING_APPROVAL: ["APPROVED", "CANCELLED", "EXPIRED"],
  APPROVED: ["SUBMITTED", "CANCELLED"],
  SUBMITTED: ["CONFIRMED", "FAILED"],
  CONFIRMED: ["SETTLED", "FAILED"],
  SETTLED: [],
  FAILED: [],
  EXPIRED: [],
  CANCELLED: [],
};

export const TERMINAL_STATES: readonly OpState[] = ["SETTLED", "FAILED", "EXPIRED", "CANCELLED"];
export const isTerminal = (s: OpState): boolean => TERMINAL_STATES.includes(s);

/** Strict transition check: entering the same state is not a transition. */
export function canTransition(from: OpState, to: OpState): boolean {
  if (from === to) return false;
  return OP_TRANSITIONS[from]?.includes(to) ?? false;
}

export class TransitionError extends Error {
  constructor(from: OpState, to: OpState, what: string) {
    super(`Blocked ${from} → ${to} for ${what}: not a legal transition.`);
    this.name = "TransitionError";
  }
}

export function assertTransition(from: OpState, to: OpState, what: string): void {
  if (!canTransition(from, to)) throw new TransitionError(from, to, what);
}
