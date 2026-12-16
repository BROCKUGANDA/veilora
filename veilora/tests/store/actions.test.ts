import { afterEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./harness";
import { seedState } from "../../lib/store/schema";
import { waitFor } from "../../lib/hardening";
import type { OpState } from "../../lib/types";

let harness: Harness | null = null;
afterEach(() => { harness?.cleanup(); harness = null; });

function futureIso(hours = 24): string {
  return new Date(Date.now() + hours * 3600e3).toISOString();
}
function pastIso(hours = 1): string {
  return new Date(Date.now() - hours * 3600e3).toISOString();
}

describe("sandbox store actions — payroll flagship workflow", () => {
  it("runs encrypt → policy → 2-of-2 approvals → settlement and records denial paths", async () => {
    harness = createHarness();
    const h = harness;
    const ids = h.getState().contributors.slice(0, 2).map((c) => c.id);
    const batchId = h.actions.createBatch("Workflow test run", ids);
    expect(batchId).not.toBe("");
    expect(h.getState().batches.find((b) => b.id === batchId)?.state).toBe("DRAFT");

    h.actions.validateBatch(batchId);
    expect(h.getState().batches.find((b) => b.id === batchId)?.state).toBe("VALIDATING");

    await h.actions.encryptBatch(batchId);
    let batch = h.getState().batches.find((b) => b.id === batchId)!;
    expect(batch.state).toBe("READY_FOR_APPROVAL");
    expect(batch.entries.every((e) => e.encRef.startsWith("enc_"))).toBe(true);
    expect(batch.budgetCheck?.passed).toBe(true);
    expect(batch.limitCheck?.passed).toBe(true);

    h.actions.requestBatchApproval(batchId);
    batch = h.getState().batches.find((b) => b.id === batchId)!;
    expect(batch.state).toBe("PENDING_APPROVAL");
    const apr = h.getState().approvals.find((a) => a.module === "payroll" && a.opId === batchId)!;
    expect(apr.status).toBe("pending");

    // Payroll admin cannot decide approvals.
    h.switchUser("m3");
    h.actions.decideApproval(apr.id, "approved");
    expect(h.getState().approvals.find((a) => a.id === apr.id)?.status).toBe("pending");

    h.switchUser("m4");
    h.actions.decideApproval(apr.id, "approved");
    expect(h.getState().approvals.find((a) => a.id === apr.id)?.decisions).toHaveLength(1);
    expect(h.getState().approvals.find((a) => a.id === apr.id)?.status).toBe("pending");

    h.switchUser("m5");
    h.actions.decideApproval(apr.id, "approved");
    expect(h.getState().approvals.find((a) => a.id === apr.id)?.status).toBe("approved");
    expect(h.getState().batches.find((b) => b.id === batchId)?.state).toBe("APPROVED");

    const spentBefore = h.getState().budgets.find((b) => b.id === "b1")!.spentUsd;
    const total = batch.entries.reduce((s, e) => s + e.amountUsd, 0);

    // Approver cannot execute settlement.
    h.switchUser("m4");
    h.actions.executeBatch(batchId);
    expect(h.getState().batches.find((b) => b.id === batchId)?.state).toBe("APPROVED");

    // Controller executes.
    h.switchUser("m2");
    h.actions.executeBatch(batchId);
    let after = h.getState().batches.find((b) => b.id === batchId)!;
    expect(after.state).toBe("SUBMITTED");
    expect(after.txRef).toMatch(/^SIM_0x/);
    expect(h.getState().budgets.find((b) => b.id === "b1")!.spentUsd).toBe(spentBefore + total);

    // Double execution is prevented (state guard).
    h.actions.executeBatch(batchId);
    expect(h.getState().batches.find((b) => b.id === batchId)?.state).toBe("SUBMITTED");

    expect(await waitFor(() => h.getState().batches.find((b) => b.id === batchId)?.state === "SETTLED", 5000)).toBe(true);
    after = h.getState().batches.find((b) => b.id === batchId)!;
    expect(after.evidence.length).toBeGreaterThan(0);

    // Unauthorized decryption attempt is recorded, not performed.
    const auditBefore = h.getState().audit.length;
    h.actions.attemptUnauthorizedDecrypt(batchId);
    expect(h.getState().audit.length).toBe(auditBefore + 1);
    expect(h.getState().audit[0].action).toBe("decryption.denied");
    expect(h.getState().notifs[0].title).toBe("Security incident");
  });

  it("halts honestly when encrypted budget policy is violated", async () => {
    const initial = seedState();
    initial.budgets = initial.budgets.map((b) => (b.id === "b1" ? { ...b, amountUsd: 1000 } : b));
    harness = createHarness(initial);
    const h = harness;
    const batchId = h.actions.createBatch("Over-budget run", ["c01"]);
    h.actions.validateBatch(batchId);
    await h.actions.encryptBatch(batchId);
    const batch = h.getState().batches.find((b) => b.id === batchId)!;
    expect(batch.state).toBe("FAILED");
    expect(batch.budgetCheck?.passed).toBe(false);
    h.actions.requestBatchApproval(batchId);
    expect(h.getState().batches.find((b) => b.id === batchId)?.state).toBe("FAILED");
  });

  it("rejects duplicate open period, invalid period, and inactive pinned policy", async () => {
    harness = createHarness();
    const h = harness;
    expect(h.actions.createBatch("ab", ["c01"])).toBe("");
    const first = h.actions.createBatch("Duplicate period run", ["c01"]);
    expect(first).not.toBe("");
    expect(h.actions.createBatch("duplicate period run", ["c02"])).toBe("");

    const state = seedState();
    state.policies = state.policies.map((p) => (p.module === "payroll" && p.version === "comp-v3.2" ? { ...p, active: false } : p));
    h.cleanup();
    harness = createHarness(state);
    const h2 = harness;
    const id = h2.actions.createBatch("Inactive policy run", ["c01"]);
    h2.actions.validateBatch(id);
    await h2.actions.encryptBatch(id);
    expect(h2.getState().batches.find((b) => b.id === id)?.state).toBe("FAILED");
  });
});

describe("sandbox store actions — approvals, expiry, delegation", () => {
  it("rejects an approval and cancels the linked payroll batch", async () => {
    harness = createHarness();
    const h = harness;
    const id = h.actions.createBatch("Reject path run", ["c01"]);
    h.actions.validateBatch(id);
    await h.actions.encryptBatch(id);
    h.actions.requestBatchApproval(id);
    const apr = h.getState().approvals.find((a) => a.module === "payroll" && a.opId === id)!;
    h.switchUser("m4");
    h.actions.decideApproval(apr.id, "rejected", "Budget timing");
    expect(h.getState().approvals.find((a) => a.id === apr.id)?.status).toBe("rejected");
    expect(h.getState().batches.find((b) => b.id === id)?.state).toBe("CANCELLED");
  });

  it("expires an overdue approval on decision attempt and expires linked ops/executions", () => {
    const initial = seedState();
    initial.approvals = initial.approvals.map((a) =>
      a.id === "apr_1053" ? { ...a, status: "pending", expiresAt: pastIso(2) } : { ...a, expiresAt: futureIso(24) },
    );
    harness = createHarness(initial);
    const h = harness;
    h.switchUser("m4");
    h.actions.decideApproval("apr_1053", "approved");
    expect(h.getState().approvals.find((a) => a.id === "apr_1053")?.status).toBe("expired");
    expect(h.getState().operations.find((o) => o.id === "op_ag1_1053")?.state).toBe("EXPIRED");
    const exec = h.getState().agents.find((a) => a.id === "ag1")?.executions.find((e) => e.id === "ae3");
    expect(exec?.state).toBe("rejected");
  });

  it("supports time-boxed delegation and prospective revocation", () => {
    harness = createHarness();
    const h = harness;
    h.switchUser("m4");
    h.actions.delegateApprovals({ toMemberName: "Tunde Adeyemi", days: 0, note: "Travel coverage" });
    const del = h.getState().delegations[0];
    expect(del).toBeDefined();
    expect(del.toMemberId).toBe("m6");
    // Days clamped to at least 1.
    expect(new Date(del.expiresAt).getTime()).toBeGreaterThan(Date.now() + 23 * 3600e3);

    // Delegate m6 has no direct permission but can decide via delegation.
    h.switchUser("m6");
    const pending = h.getState().approvals.find((a) => a.status === "pending")!;
    h.actions.decideApproval(pending.id, "approved");
    const decided = h.getState().approvals.find((a) => a.id === pending.id)!;
    expect(decided.decisions).toHaveLength(1);
    expect(decided.decisions[0].onBehalfOf).toBe("Sofia Alvarez");

    h.switchUser("m4");
    h.actions.revokeDelegation(del.id);
    expect(h.getState().delegations.find((d) => d.id === del.id)?.active).toBe(false);
  });

  it("re-evaluates pending approvals when an approver is suspended", () => {
    const initial = seedState();
    initial.approvals = initial.approvals.map((a) => (a.id === "apr_1053" ? { ...a, expiresAt: futureIso(24) } : a));
    harness = createHarness(initial);
    const h = harness;
    h.switchUser("m4");
    h.actions.decideApproval("apr_1053", "approved");
    expect(h.getState().approvals.find((a) => a.id === "apr_1053")?.decisions).toHaveLength(1);
    // Suspending m4 revokes their pending decision.
    h.switchUser("m1");
    h.actions.setMemberStatus("m4", "suspended");
    expect(h.getState().approvals.find((a) => a.id === "apr_1053")?.decisions).toHaveLength(0);
  });
});

describe("sandbox store actions — RBAC, pause, organization safety", () => {
  it("denies unauthorized roles and blocks all financial actions during emergency pause", () => {
    harness = createHarness();
    const h = harness;
    h.switchUser("m6"); // Contributor
    expect(h.actions.createBatch("Contributor attempt", ["c01"])).toBe("");
    expect(h.getState().audit.some((a) => a.action === "action.denied")).toBe(true);

    h.switchUser("m10"); // Emergency security admin
    h.actions.toggleEmergencyPause();
    expect(h.getState().emergencyPaused).toBe(true);

    h.switchUser("m1"); // Owner still blocked while paused
    expect(h.actions.createBatch("Paused attempt", ["c01"])).toBe("");
    expect(h.toasts.some((t) => t.title === "Operations paused")).toBe(true);
    h.actions.toggleEmergencyPause();
    expect(h.getState().emergencyPaused).toBe(false);
  });

  it("protects the last active owner and does not allow reactivating revoked agents", () => {
    harness = createHarness();
    const h = harness;
    h.switchUser("m1");
    h.actions.setMemberRole("m1", "Approver");
    expect(h.getState().members.find((m) => m.id === "m1")?.role).toBe("Organization owner");
    h.actions.setMemberStatus("m1", "suspended");
    expect(h.getState().members.find((m) => m.id === "m1")?.status).toBe("active");

    h.actions.setAgentStatus("ag1", "revoked");
    h.actions.setAgentStatus("ag1", "active");
    expect(h.getState().agents.find((a) => a.id === "ag1")?.status).toBe("revoked");
  });
});

describe("sandbox store actions — agents, grants, treasury, procurement", () => {
  it("enforces agent mandate limits and routes human-gated executions through 2-of-2 approval", async () => {
    const initial = seedState();
    initial.agents = initial.agents.map((a) => (a.id === "ag1" ? { ...a, expiresAt: futureIso(24 * 30), requiresHumanApproval: true } : a));
    harness = createHarness(initial);
    const h = harness;
    h.switchUser("m1");

    // Above per-tx limit (ag1 txLimitUsd = 2500) → rejected + audit.
    const execBefore = h.getState().agents.find((a) => a.id === "ag1")!.executions.length;
    h.actions.agentPrepare("ag1", { action: "treasury.convert", amountUsd: 3000, justification: "too large" });
    const ag = h.getState().agents.find((a) => a.id === "ag1")!;
    expect(ag.executions.length).toBe(execBefore + 1);
    expect(ag.executions[0].state).toBe("rejected");
    expect(h.getState().audit.some((a) => a.action === "mandate.violation")).toBe(true);

    // Within limits, human approval required.
    const spentBefore = ag.spentUsd;
    h.actions.agentPrepare("ag1", { action: "treasury.convert", amountUsd: 1000, justification: "float rebalance" });
    const pendingApr = h.getState().approvals[0];
    expect(pendingApr.module).toBe("agents");
    expect(pendingApr.status).toBe("pending");
    const op = h.getState().operations.find((o) => o.id === pendingApr.opId)!;
    expect(op.state).toBe("PENDING_APPROVAL");
    expect(h.getState().agents.find((a) => a.id === "ag1")!.spentUsd).toBe(spentBefore);

    h.switchUser("m4"); h.actions.decideApproval(pendingApr.id, "approved");
    h.switchUser("m5"); h.actions.decideApproval(pendingApr.id, "approved");
    const updatedOp = h.getState().operations.find((o) => o.id === pendingApr.opId)!;
    expect(["SUBMITTED", "CONFIRMED", "SETTLED"]).toContain(updatedOp.state);
    const updatedAg = h.getState().agents.find((a) => a.id === "ag1")!;
    expect(updatedAg.spentUsd).toBe(spentBefore + 1000);
    expect(updatedAg.executions[0].state).toBe("executed");
    expect(await waitFor(() => h.getState().operations.find((o) => o.id === pendingApr.opId)?.state === "SETTLED", 5000)).toBe(true);
  });

  it("settles a ready grant milestone after 2-of-2 approval and blocks over-budget approvals", () => {
    const initial = seedState();
    initial.approvals = initial.approvals.map((a) => (a.id === "apr_1054" ? { ...a, expiresAt: futureIso(24) } : a));
    harness = createHarness(initial);
    const h = harness;
    h.switchUser("m1");

    // Existing pending milestone op prevents duplicate request.
    h.actions.disburseMilestone("gp1", "ga3", "gm8");
    expect(h.getState().approvals.filter((a) => a.module === "grants" && a.opId === "op_gm8")).toHaveLength(1);

    const budgetBefore = h.getState().budgets.find((b) => b.id === "b2")!.spentUsd;
    h.switchUser("m4"); h.actions.decideApproval("apr_1054", "approved");
    h.switchUser("m5"); h.actions.decideApproval("apr_1054", "approved");
    const prog = h.getState().programs.find((p) => p.id === "gp1")!;
    const app = prog.applications.find((a) => a.id === "ga3")!;
    expect(app.milestones.find((m) => m.id === "gm8")?.status).toBe("disbursed");
    expect(h.getState().budgets.find((b) => b.id === "b2")!.spentUsd).toBe(budgetBefore + 7000);
    expect(["SUBMITTED", "CONFIRMED", "SETTLED"]).toContain(h.getState().operations.find((o) => o.id === "op_gm8")?.state);

    // New program: second approval exceeding remaining budget is blocked.
    h.switchUser("m1");
    const pid = h.actions.createProgram({ name: "Tiny program", description: "test", totalUsd: 100, eligibility: [] });
    expect(pid).not.toBe("");
    h.actions.submitApplication(pid, { applicant: "Org A", title: "First project", summary: "x", requestedUsd: 80 });
    h.actions.submitApplication(pid, { applicant: "Org B", title: "Second project", summary: "y", requestedUsd: 50 });
    const progNow = h.getState().programs.find((p) => p.id === pid)!;
    const [first, second] = progNow.applications;
    h.actions.setApplicationStatus(pid, first.id, "approved");
    const secondBefore = h.getState().programs.find((p) => p.id === pid)!.applications.find((a) => a.id === second.id)!.status;
    h.actions.setApplicationStatus(pid, second.id, "approved");
    expect(h.getState().programs.find((p) => p.id === pid)!.applications.find((a) => a.id === second.id)!.status).toBe(secondBefore);
    expect(h.toasts.some((t) => t.title === "Approval blocked")).toBe(true);
  });

  it("auto-settles sub-threshold treasury operations and gates threshold operations on approval", async () => {
    harness = createHarness();
    const h = harness;
    h.switchUser("m1");
    await h.actions.createTreasuryOperation({ title: "Small transfer", amountUsd: 1500, recipient: "Ops vendor" });
    const small = h.getState().operations[0];
    expect(["SUBMITTED", "CONFIRMED", "SETTLED"]).toContain(small.state);
    expect(await waitFor(() => h.getState().operations.find((o) => o.id === small.id)?.state === "SETTLED", 5000)).toBe(true);

    await h.actions.createTreasuryOperation({ title: "Large transfer", amountUsd: 9000, recipient: "Treasury counterparty" });
    const large = h.getState().operations.find((o) => o.title === "Large transfer")!;
    expect(large.state).toBe("PENDING_APPROVAL");
    const apr = h.getState().approvals.find((a) => a.opId === large.id)!;
    expect(apr.module).toBe("treasury");
    h.switchUser("m4"); h.actions.decideApproval(apr.id, "approved");
    h.switchUser("m5"); h.actions.decideApproval(apr.id, "approved");
    expect(["SUBMITTED", "CONFIRMED", "SETTLED"]).toContain(h.getState().operations.find((o) => o.id === large.id)?.state as OpState);
  });

  it("seals procurement bids, enforces evaluation/award ordering, and discloses only the award", async () => {
    harness = createHarness();
    const h = harness;
    h.switchUser("m1");
    const rfqId = h.actions.createRfq({ title: "Audit services", description: "Sealed RFQ", criteria: ["Price", "Quality"], closesInDays: 5 });
    expect(rfqId).not.toBe("");
    await h.actions.submitBid(rfqId, "Vendor One", 12000);
    await h.actions.submitBid(rfqId, "Vendor One", 11000); // duplicate vendor rejected
    const rfq = h.getState().rfqs.find((r) => r.id === rfqId)!;
    expect(rfq.bids).toHaveLength(1);
    expect(rfq.bids[0].encRef).toMatch(/^enc_/);

    h.actions.awardBid(rfqId, rfq.bids[0].id); // cannot award before evaluation
    expect(h.getState().rfqs.find((r) => r.id === rfqId)?.status).toBe("open");

    h.actions.beginEvaluation(rfqId);
    h.actions.awardBid(rfqId, rfq.bids[0].id);
    expect(h.getState().rfqs.find((r) => r.id === rfqId)?.award?.vendorName).toBe("Vendor One");
    h.actions.discloseOutcome(rfqId);
    const done = h.getState().rfqs.find((r) => r.id === rfqId)!;
    expect(done.status).toBe("disclosed");
    expect(done.disclosed?.amountUsd).toBe(12000);
  });
});
