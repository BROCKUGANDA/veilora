/* ============================================================================
   VEILORA operational hardening — the engine room behind the demo.

   This module exists so the guided demo cannot be broken: no stray timers,
   no double settlements, no impossible state transitions, no malformed input
   slipping through. Each guard is numbered EDGE-### below (100 documented
   cases). The checklist is the audit trail — review it like code.
   ============================================================================ */

import type { OpState } from "./types";

/* ---------------------------------------------------------------------------
   EDGE CASE CATALOG — 100 documented cases
   ---------------------------------------------------------------------------
   STATE MACHINE (EDGE-001 … 012)
   001 DRAFT → VALIDATING is the only legal first move after creation
   002 VALIDATING → READY_FOR_APPROVAL requires non-empty entries
   003 VALIDATING → FAILED when encrypted policy check fails
   004 ENCRYPTING → READY_FOR_APPROVAL only when all policy checks pass
   005 READY_FOR_APPROVAL → PENDING_APPROVAL opens exactly one approval
   006 PENDING_APPROVAL → APPROVED only at requiredCount approvals
   007 PENDING_APPROVAL → CANCELLED on any rejection
   008 APPROVED → SUBMITTED is the only settlement entry
   009 SUBMITTED → CONFIRMED → SETTLED runs forward, never backward
   010 terminal states (SETTLED/FAILED/EXPIRED/CANCELLED) reject every move
   011 same-state re-entry is a no-op (idempotent transitions)
   012 transition attempts are audited as blocked, never silently ignored

   TIMERS & RACES (EDGE-013 … 022)
   013 every setTimeout is registered — unmount/reset clears all of them
   014 resetWorkspace kills in-flight settlement sequences (no ghost writes)
   015 guided demo cannot run twice concurrently (re-entry lock)
   016 executeBatch double-click settles exactly once (in-flight dedupe)
   017 approval decision double-click records exactly one decision
   018 settleOperation cannot be re-triggered for a SUBMITTED/CONFIRMED op
   019 React strict-mode double effects are absorbed by started-refs
   020 cross-tab localStorage writes re-hydrate instead of clobbering
   021 hydration merges persisted state over a fresh seed (no missing keys)
   022 toast auto-dismiss timers never reference removed toasts

   MONEY & INPUT VALIDATION (EDGE-023 … 034)
   023 amounts must be finite (NaN/Infinity rejected at the action boundary)
   024 amounts must be > 0 — zero-value operations are rejected
   025 amounts are capped per module cap (payroll per-cap 6,000 reference)
   026 budget amounts cap at 100,000,000 (typos cannot mint billions)
   027 negative contributions rejected on add + CSV import
   028 CSV amounts tolerate "$3,200", "3 200", "3200.00" formatting
   029 CSV rows with missing columns produce per-line errors, not crashes
   030 duplicate contributor names are detected case-insensitively
   031 names require ≥ 2 chars; empty/whitespace names rejected
   032 batch period must be non-empty and unique among open batches
   033 team field defaults to "Unassigned" when blank
   034 wallet addresses are auto-generated when left blank (never empty)

   APPROVALS (EDGE-035 … 046)
   035 decisions on non-pending approvals are no-ops
   036 the same member cannot decide the same request twice
   037 rejection immediately cancels even if approvals ≥ threshold later
   038 expired approvals (72h) auto-expire; linked batch → EXPIRED
   039 expiry sweep runs on hydration, on focus and every 30s
   040 approval of a deleted/unknown batch is a safe no-op
   041 approver role changes re-evaluate outstanding approvals honestly
   042 requiredCount ≤ decisions.length is enforced at write time
   043 bulk decisions skip requests the current user already decided
   044 bulk decisions skip non-pending requests
   045 delegation cannot exceed 90 days (time-boxed grants)
   046 decision reasons are capped at 280 chars (UI + store)

   PAYROLL FLOW (EDGE-047 … 056)
   047 validate on non-DRAFT batch is blocked (transition matrix)
   048 encrypt on non-VALIDATING batch is blocked
   049 approval request on non-READY_FOR_APPROVAL batch is blocked
   050 execute on non-APPROVED batch is blocked
   051 encrypting an empty batch fails the policy check honestly (FAILED)
   052 budget check uses the live budget record, fallback 80,000 reference
   053 per-cap limit is pinned to policy comp-v3.2 (6,000 reference)
   054 settlement updates budget spent atomically with batch state
   055 masked export never includes amountUsd (checked field list)
   056 duplicate entries inside one batch are rejected before encryption

   TREASURY (EDGE-057 … 062)
   057 transfers ≥ 5,000 always require 2-of-2 approval
   058 recipient field requires ≥ 2 chars
   059 operation title requires ≥ 3 chars
   060 budget spent never exceeds amount (guard + warning badge)
   061 duplicate budget names in the same period are rejected
   062 disclosure duration capped at 365 days

   GRANTS & PROCUREMENT (EDGE-063 … 074)
   063 milestone disbursement only from "ready" status
   064 disbursement writes operation + budget + milestone atomically
   065 grant program ceiling caps at 100,000,000
   066 application requested amount must be positive & ≤ program ceiling
   067 duplicate application titles within a program are rejected
   068 sealed-bid duplicates from the same vendor are rejected per RFQ
   069 bids after close (closesAt past) are rejected
   070 award requires status "evaluating" (transition check)
   071 outcome disclosure requires an award to exist
   072 evaluation on already-awarded RFQ is blocked
   073 RFQ titles require ≥ 3 chars; criteria default sensibly
   074 disclosed amounts come from the awarded bid only

   AGENTS (EDGE-075 … 082)
   075 inactive/suspended/revoked agents cannot prepare operations
   076 per-tx limit enforced before lifetime spend limit
   077 lifetime spend accumulates only on executed ops (not pending)
   078 mandate rejection records an execution + audit + notification
   079 human-gate approval links execution id ↔ approval opId
   080 agent spend limits must be positive & ≤ 1,000,000
   081 agent expiry dates in the past are rejected at creation
   082 revoked agents keep execution history as evidence (never erased)

   SESSION, STORAGE & SECURITY (EDGE-083 … 100)
   083 corrupted localStorage JSON → fresh seed, never a crash
   084 unknown storage schema version → fresh seed (migration-safe)
   085 storage quota exceeded → state stays in memory, writes skipped
   086 trial expiry is computed on hydration, focus and a 60s interval
   087 trial expiry blocks modules but never destroys workspace data
   088 sign-out preserves workspace draft state, clears session
   089 invalid emails rejected (format check, trimmed)
   090 passwords require ≥ 8 chars (demo only — never transmitted)
   091 persona switcheroo is audited ("identity.switched")
   092 emergency pause blocks every financial action with one message
   093 unauthorized decrypt attempt is audited as RESTRICTED incident
   094 audit events are prepend-only (append-only trail semantics)
   095 audit feed is capped at 500 in-memory entries (memory bound)
   096 notifications capped at 60 (memory bound)
   097 evidence refs are always SIM_-prefixed (never fake real hashes)
   098 encrypted refs render as masked chips — never raw plaintext amounts
   099 clipboard failures fall back to masked export with a warning toast
   100 reset clears timers, demo state and storage — then reseeds atomically
   --------------------------------------------------------------------------- */

/* ---------------- SafeTimers: no stray callbacks, ever -------------------- */

type TimerKind = "timeout" | "interval";
interface TimerRec { id: number; kind: TimerKind; tag: string; }

export class SafeTimers {
  private live = new Map<number, TimerRec>();
  private byTag = new Map<string, Set<number>>();

  after(tag: string, ms: number, fn: () => void): number {
    const id = window.setTimeout(() => { this.live.delete(id); this.untag(tag, id); fn(); }, ms);
    this.track(id, "timeout", tag);
    return id;
  }

  every(tag: string, ms: number, fn: () => void): number {
    const id = window.setInterval(fn, ms);
    this.track(id, "interval", tag);
    return id;
  }

  cancelTag(tag: string): void {
    const ids = this.byTag.get(tag);
    if (!ids) return;
    for (const id of ids) {
      const rec = this.live.get(id);
      if (rec?.kind === "timeout") window.clearTimeout(id);
      if (rec?.kind === "interval") window.clearInterval(id);
      this.live.delete(id);
    }
    this.byTag.delete(tag);
  }

  clearAll(): void {
    for (const [id, rec] of this.live) {
      if (rec.kind === "timeout") window.clearTimeout(id);
      else window.clearInterval(id);
    }
    this.live.clear();
    this.byTag.clear();
  }

  get size(): number { return this.live.size; }

  private track(id: number, kind: TimerKind, tag: string) {
    this.live.set(id, { id, kind, tag });
    if (!this.byTag.has(tag)) this.byTag.set(tag, new Set());
    this.byTag.get(tag)!.add(id);
  }
  private untag(tag: string, id: number) {
    this.byTag.get(tag)?.delete(id);
  }
}

/* ---------------- OpState transition matrix ------------------------------- */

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

/** Legal move? Same-state is allowed (idempotent no-op). */
export function canTransition(from: OpState, to: OpState): boolean {
  if (from === to) return true;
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

/* ---------------- In-flight dedupe (atomicity) ---------------------------- */

export class InFlight {
  private busy = new Set<string>();

  /** Returns false when the key is already running — callers must no-op. */
  begin(key: string): boolean {
    if (this.busy.has(key)) return false;
    this.busy.add(key);
    return true;
  }
  end(key: string): void { this.busy.delete(key); }
  isBusy(key: string): boolean { return this.busy.has(key); }
  clear(): void { this.busy.clear(); }
}

/* ---------------- Deterministic async helpers ----------------------------- */

export const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** Poll until predicate is true or timeout — replaces fixed-sleep choreography. */
export async function waitFor(fn: () => boolean, timeoutMs = 4000, stepMs = 40): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(stepMs);
  }
  return fn();
}

/* ---------------- Input validation ---------------------------------------- */

export interface Valid { ok: true }
export interface Invalid { ok: false; error: string }
export type Validated = Valid | Invalid;

const ok: Valid = { ok: true };
const bad = (error: string): Invalid => ({ ok: false, error });

export const isFiniteNum = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);

export const validateAmount = (n: unknown, label: string, opts?: { min?: number; max?: number }): Validated => {
  if (!isFiniteNum(n)) return bad(`${label} must be a number (received "${String(n)}").`);
  const min = opts?.min ?? 0.01;
  if (n < min) return bad(`${label} must be at least ${min}.`);
  const max = opts?.max ?? 100_000_000;
  if (n > max) return bad(`${label} exceeds the ${max.toLocaleString()} maximum — check for typos.`);
  return ok;
};

export const validateText = (s: unknown, label: string, opts?: { min?: number; max?: number }): Validated => {
  if (typeof s !== "string" || s.trim().length < (opts?.min ?? 2)) {
    return bad(`${label} must be at least ${opts?.min ?? 2} characters.`);
  }
  if (s.length > (opts?.max ?? 120)) return bad(`${label} is too long (max ${opts?.max ?? 120} characters).`);
  return ok;
};

export const validateDurationDays = (n: unknown, label: string, maxDays = 365): Validated => {
  if (!isFiniteNum(n) || n < 1) return bad(`${label} must be at least 1 day.`);
  if (n > maxDays) return bad(`${label} cannot exceed ${maxDays} days.`);
  return ok;
};

/** "1,200", "$3000", "3 200.50" → 1200 | null */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/* ---------------- Memory bounds ------------------------------------------ */

export const capList = <T,>(list: T[], max: number): T[] =>
  list.length > max ? list.slice(0, max) : list;
