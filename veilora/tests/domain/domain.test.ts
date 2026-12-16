import { describe, expect, it } from "vitest";
import {
  parseMoneyInput, parseCsvRows, computeBatchTotal, computePayrollBand, lintPayrollBatch, POLICY_LIMITS,
} from "../../lib/domain/payroll";
import { canTransition, assertTransition, isTerminal, TransitionError } from "../../lib/domain/stateMachine";
import { treasuryHealth, formatRunway } from "../../lib/domain/treasury";
import {
  allocatedExcluding, remainingProgramBudget, remainingProgramBudgetExcluding, canApproveApplication, canDisburseMilestone, canSetApplicationStatus,
} from "../../lib/domain/grants";
import { normalizeWeights, evaluateBids } from "../../lib/domain/procurement";
import * as D from "../../lib/data";

describe("payroll domain", () => {
  it("parses tolerant money inputs and rejects malformed ones", () => {
    expect(parseMoneyInput("$3,200")).toBe(3200);
    expect(parseMoneyInput("3 200.50")).toBe(3200.5);
    expect(parseMoneyInput("")).toBeNull();
    expect(parseMoneyInput("-5")).toBeNull();
    expect(parseMoneyInput("1e3")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNull();
  });

  it("parses CSV with header, duplicates and validation errors", () => {
    const csv = [
      "name, team, compensation",
      "Grace Hopper, Research, $4,100",
      "Alan Turing, Engineering, 3900",
      "Grace Hopper, Research, 4200",
      "X, Ops, 100",
      "Ada Lovelace, Design, 3500",
      "Bad Amount, Design, -10",
      "Katherine Johnson, Research, 4500",
    ].join("\n");
    const parsed = parseCsvRows(csv, ["Ada Lovelace"]);
    expect(parsed.rows.map((r) => r.name)).toEqual(["Grace Hopper", "Alan Turing", "Katherine Johnson"]);
    expect(parsed.dupes).toEqual(["Grace Hopper", "Ada Lovelace"]);
    expect(parsed.errors.length).toBe(2);
    // Within-file duplicate was counted in dupes, not rows.
    expect(parsed.rows.filter((r) => r.name === "Grace Hopper")).toHaveLength(1);
  });

  it("computes totals, bands and lint findings", () => {
    const entries = [
      { id: "pe_a", contributorId: "a", contributorName: "A", team: "T", amountUsd: 1000, encRef: "enc_a" },
      { id: "pe_b", contributorId: "b", contributorName: "B", team: "T", amountUsd: 3000, encRef: "enc_b" },
      { id: "pe_c", contributorId: "c", contributorName: "C", team: "T", amountUsd: 2000, encRef: "enc_c" },
    ];
    expect(computeBatchTotal(entries)).toBe(6000);
    const band = computePayrollBand(entries, POLICY_LIMITS.perContributorCapUsd);
    expect(band).toEqual({ min: 1000, max: 3000, median: 2000, cap: 6000, overCap: 0, width: 2000 });
    expect(computePayrollBand([])).toBeNull();

    const bad = [
      ...entries,
      { id: "pe_a2", contributorId: "a", contributorName: "A", team: "T", amountUsd: 1000, encRef: "enc_a2" },
      { id: "pe_d", contributorId: "d", contributorName: "D", team: "T", amountUsd: 9000, encRef: "enc_d" },
    ];
    const items = lintPayrollBatch({ entries: bad }, 6000);
    expect(items.some((i) => i.level === "critical" && i.text.includes("Duplicate"))).toBe(true);
    expect(items.some((i) => i.level === "warning" && i.text.includes("D"))).toBe(true);
    expect(items.some((i) => i.level === "critical" && i.text.includes("budget"))).toBe(true);
    const clean = lintPayrollBatch({ entries }, 8000);
    expect(clean).toHaveLength(1);
    expect(clean[0].level).toBe("info");
    const empty = lintPayrollBatch({ entries: [] }, 8000);
    expect(empty[0].text).toContain("empty");
  });
});

describe("operation state machine", () => {
  it("allows only declared forward transitions and rejects same-state", () => {
    expect(canTransition("DRAFT", "VALIDATING")).toBe(true);
    expect(canTransition("DRAFT", "DRAFT")).toBe(false);
    expect(canTransition("DRAFT", "SETTLED")).toBe(false);
    expect(canTransition("SETTLED", "SUBMITTED")).toBe(false);
    expect(canTransition("PENDING_APPROVAL", "EXPIRED")).toBe(true);
    expect(isTerminal("SETTLED")).toBe(true);
    expect(isTerminal("SUBMITTED")).toBe(false);
    expect(() => assertTransition("DRAFT", "APPROVED", "test")).toThrow(TransitionError);
    expect(() => assertTransition("DRAFT", "VALIDATING", "test")).not.toThrow();
  });
});

describe("treasury domain", () => {
  it("computes health score, runway and formatting", () => {
    const h = treasuryHealth(D.ASSETS, D.BUDGETS, 26000);
    expect(h.runwayMonths).toBeGreaterThan(0);
    expect(h.score).toBeGreaterThanOrEqual(0);
    expect(h.score).toBeLessThanOrEqual(100);
    expect(formatRunway(12.345)).toBe("12.3 months");
    expect(formatRunway(Number.NaN)).toBe("—");
    expect(treasuryHealth([], [], 0)).toMatchObject({ runwayMonths: 0, budgetUtilization: 0 });
  });
});

describe("grants domain", () => {
  const prog = D.GRANT_PROGRAMS[0];
  it("computes remaining budget excluding approved allocations and the current application", () => {
    expect(allocatedExcluding(prog)).toBe(18500);
    expect(allocatedExcluding(prog, "ga3")).toBe(0);
    expect(remainingProgramBudget(prog)).toBe(231500);
    expect(remainingProgramBudget(prog, "ga3")).toBe(250000);
    expect(remainingProgramBudgetExcluding(prog, 10000)).toBe(221500);
    const rich = prog.applications.find((a) => a.id === "ga1")!;
    expect(canApproveApplication(prog, rich)).toBe(true);
    const tooBig = { ...rich, requestedUsd: 999999 };
    expect(canApproveApplication(prog, tooBig)).toBe(false);
  });

  it("gates milestones and application transitions", () => {
    const app = prog.applications.find((a) => a.id === "ga3")!;
    expect(canDisburseMilestone(app.milestones.find((m) => m.id === "gm8")!)).toBe(true);
    expect(canDisburseMilestone(app.milestones.find((m) => m.id === "gm7")!)).toBe(false);
    expect(canDisburseMilestone(app.milestones.find((m) => m.id === "gm9")!)).toBe(false);
    expect(canSetApplicationStatus("submitted", "approved")).toBe(true);
    expect(canSetApplicationStatus("review", "rejected")).toBe(true);
    expect(canSetApplicationStatus("approved", "rejected")).toBe(false);
    expect(canSetApplicationStatus("rejected", "approved")).toBe(false);
  });
});

describe("procurement domain", () => {
  const rfq = D.RFQS[0];
  it("normalizes missing weights and evaluates bids deterministically", () => {
    expect(normalizeWeights(["a", "b", "c"], [3, Number.NaN, -1])).toEqual([3, 2, 2]);
    expect(normalizeWeights(["a", "b"], [3])).toEqual([3, 2]);
    const scored = evaluateBids(rfq, [5, 4, 3, 2]);
    expect(scored).toHaveLength(rfq.bids.length);
    expect(scored.map((s) => s.bidId).sort()).toEqual(rfq.bids.map((b) => b.id).sort());
    const again = evaluateBids(rfq, [5, 4, 3, 2]);
    expect(again).toEqual(scored);
    // sorted descending by weighted total
    for (let i = 1; i < scored.length; i++) expect(scored[i - 1].total).toBeGreaterThanOrEqual(scored[i].total);
  });
});
