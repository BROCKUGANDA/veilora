/* VEILORA operational hardening primitives: registered timers, in-flight dedupe, input validators, memory bounds.
   Transition rules live in lib/domain/stateMachine.ts (strict: same-state is not a transition). */

export {
  OP_TRANSITIONS,
  TERMINAL_STATES,
  isTerminal,
  canTransition,
  assertTransition,
  TransitionError,
} from "./domain/stateMachine";

type TimerKind = "timeout" | "interval";
interface TimerRec {
  id: ReturnType<typeof setTimeout>;
  kind: TimerKind;
  tag: string;
}

/** Tracks timers so reset/unmount cancels them; browser + Node compatible. */
export class SafeTimers {
  private live = new Map<ReturnType<typeof setTimeout>, TimerRec>();
  private byTag = new Map<string, Set<ReturnType<typeof setTimeout>>>();

  after(tag: string, ms: number, fn: () => void): ReturnType<typeof setTimeout> {
    const id = setTimeout(() => {
      this.live.delete(id);
      this.untag(tag, id);
      fn();
    }, ms);
    this.track(id, "timeout", tag);
    return id;
  }

  every(tag: string, ms: number, fn: () => void): ReturnType<typeof setInterval> {
    const id = setInterval(fn, ms);
    this.track(id, "interval", tag);
    return id;
  }

  cancelTag(tag: string): void {
    const ids = this.byTag.get(tag);
    if (!ids) return;
    for (const id of ids) {
      const rec = this.live.get(id);
      if (rec?.kind === "timeout") clearTimeout(id);
      if (rec?.kind === "interval") clearInterval(id);
      this.live.delete(id);
    }
    this.byTag.clear();
  }

  clearAll(): void {
    for (const [id, rec] of this.live) {
      if (rec.kind === "timeout") clearTimeout(id);
      else clearInterval(id);
    }
    this.live.clear();
    this.byTag.clear();
  }

  get size(): number {
    return this.live.size;
  }

  private track(id: ReturnType<typeof setTimeout>, kind: TimerKind, tag: string) {
    this.live.set(id, { id, kind, tag });
    if (!this.byTag.has(tag)) this.byTag.set(tag, new Set());
    this.byTag.get(tag)!.add(id);
  }

  private untag(tag: string, id: ReturnType<typeof setTimeout>) {
    this.byTag.get(tag)?.delete(id);
  }
}

/** Synchronous in-flight dedupe (double-click atomicity for async actions). */
export class InFlight {
  private busy = new Set<string>();

  begin(key: string): boolean {
    if (this.busy.has(key)) return false;
    this.busy.add(key);
    return true;
  }
  end(key: string): void {
    this.busy.delete(key);
  }
  isBusy(key: string): boolean {
    return this.busy.has(key);
  }
  clear(): void {
    this.busy.clear();
  }
}

export function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

/** Poll until predicate is true or timeout. */
export async function waitFor(fn: () => boolean, timeoutMs = 4000, stepMs = 40): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(stepMs);
  }
  return fn();
}

/* ---------------- Input validation ---------------------------------------- */

export interface Valid {
  ok: true;
}
export interface Invalid {
  ok: false;
  error: string;
}
export type Validated = Valid | Invalid;

const ok: Valid = { ok: true };
const bad = (error: string): Invalid => ({ ok: false, error });

export const isFiniteNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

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

export const capList = <T,>(list: T[], max: number): T[] => (list.length > max ? list.slice(0, max) : list);
