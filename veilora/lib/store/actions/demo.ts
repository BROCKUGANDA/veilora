/* Guided payroll demo: validate → encrypt → policy → 2-of-2 approve → settle, orchestrating slice actions. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import { freshDemoRun, type Actions, type DemoStep, type DemoStepKey } from "../types";
import type { PayrollBatch, PayrollEntry } from "../../types";
import { idempotencyKey } from "../../simcrypto";
import { POLICY_LIMITS } from "../../domain/payroll";
import { sleep, waitFor } from "../../hardening";
import { applyApprovalOutcome } from "./approvals";

export function createDemoActions(ctx: ActionCtx): Pick<Actions, "guidedPayrollDemo"> {
  const guidedPayrollDemo: Actions["guidedPayrollDemo"] = async (targetId) => {
    const a0 = ctx.getActions();
    if (!a0) return;
    if (!ctx.requirePerm("act:payroll.create") || !ctx.requirePerm("act:payroll.execute") || !ctx.requirePerm("act:approval.decide")) return;
    if (!ctx.guard()) return;
    if (!ctx.inflight.begin("guided-demo")) {
      ctx.toast({ kind: "warning", title: "Demo already running", body: "Wait for the current guided demo to finish." });
      return;
    }

    const step = (key: DemoStepKey, patch: Partial<DemoStep>) =>
      ctx.setDemoRun((d) => ({ ...d, steps: d.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));

    try {
      const state0 = ctx.getState();
      let batch = targetId ? state0.batches.find((b) => b.id === targetId) : undefined;
      if (!batch) batch = state0.batches.find((b) => b.id === "pb_dec_2026");
      const unusable = !batch || ["SETTLED", "FAILED", "EXPIRED", "CANCELLED", "VALIDATING", "ENCRYPTING"].includes(batch.state);

      if (unusable) {
        const budget = state0.budgets.find((b) => b.name === "Monthly compensation");
        const remaining = Math.max(0, (budget?.amountUsd ?? 80000) - (budget?.spentUsd ?? 0));
        const cap = POLICY_LIMITS.perContributorCapUsd;
        const picked: typeof state0.contributors = [];
        let total = 0;
        for (const c of state0.contributors.filter((c) => c.active)) {
          if (c.compUsd > cap) continue;
          if (total + c.compUsd > remaining) continue;
          picked.push(c);
          total += c.compUsd;
        }
        if (picked.length === 0) {
          ctx.toast({ kind: "critical", title: "Demo cannot start", body: "Remaining monthly budget is too low for fresh contributors — reset the workspace to run again." });
          return;
        }
        const id = rid("pb");
        const at = nowIso();
        const period = `Guided demo — ${new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
        const entries: PayrollEntry[] = picked.map((c) => ({
          id: rid("pe"), contributorId: c.id, contributorName: c.name, team: c.team, amountUsd: c.compUsd, encRef: "",
        }));
        const fresh: PayrollBatch = {
          id, period, state: "DRAFT", entries, approvalIds: [], evidence: [], idempotencyKey: idempotencyKey(),
          policyVersion: "comp-v3.2", createdAt: at,
          history: [{ at, state: "DRAFT", note: `Guided demo batch with ${entries.length} contributors` }],
        };
        ctx.commit((p) => ({ ...p, batches: [fresh, ...p.batches] }));
        batch = fresh;
      }
      if (!batch) return;

      const batchId = batch.id;
      const batchPeriod = batch.period;
      const run = freshDemoRun();
      run.active = true;
      run.batchId = batchId;
      run.batchPeriod = batchPeriod;
      run.startedAt = nowIso();
      ctx.setDemoRun(() => run);
      ctx.toast({ kind: "info", title: "Guided demo started", body: `Watch "${batchPeriod}": encrypt → policy → approve → settle.` });

      /* 1 — validate */
      step("validate", { state: "active" });
      a0.validateBatch(batchId);
      await waitFor(() => ctx.getState().batches.find((b) => b.id === batchId)?.state === "VALIDATING", 3000);
      let b = ctx.getState().batches.find((x) => x.id === batchId);
      if (b?.state !== "VALIDATING") {
        step("validate", { state: "failed", note: "Validation could not complete — see the payroll page for details." });
        ctx.setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: nowIso() }));
        return;
      }
      step("validate", { state: "done" });

      /* 2 — encrypt (includes policy evaluation inside encryptBatch) */
      step("encrypt", { state: "active" });
      await a0.encryptBatch(batchId);
      await waitFor(() => ["READY_FOR_APPROVAL", "FAILED"].includes(ctx.getState().batches.find((x) => x.id === batchId)?.state ?? ""), 6000);
      b = ctx.getState().batches.find((x) => x.id === batchId);
      if (b?.state !== "READY_FOR_APPROVAL") {
        step("encrypt", { state: "failed", note: "Encryption did not complete." });
        step("policy", { state: "failed", note: "Encrypted policy check did not pass — the operation stopped honestly." });
        ctx.setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: nowIso() }));
        ctx.toast({ kind: "critical", title: "Demo halted", body: "Encrypted policy check did not pass — operation stopped honestly." });
        return;
      }
      step("encrypt", { state: "done" });
      step("policy", { state: "active" });
      await sleep(600);
      step("policy", { state: "done", note: "Encrypted aggregate ≤ encrypted budget · every entry ≤ cap" });

      /* 3 — approvals (2-of-2) */
      step("approve", { state: "active" });
      a0.requestBatchApproval(batchId);
      await waitFor(() => ctx.getState().approvals.some((x) => x.module === "payroll" && x.opId === batchId && x.status === "pending"), 3000);
      const req = ctx.getState().approvals.find((x) => x.module === "payroll" && x.opId === batchId && x.status === "pending");
      if (req) {
        await sleep(700);
        const at = nowIso();
        ctx.commit((p) => ({
          ...p,
          approvals: p.approvals.map((x) => (x.id === req.id ? {
            ...x, status: "approved",
            decisions: [
              { memberId: "m4", name: "Sofia Alvarez", role: "Approver", decision: "approved", at },
              { memberId: "m5", name: "Jonas Weber", role: "Approver", decision: "approved", at },
            ],
          } : x)),
        }));
        ctx.audit("approvals", "S. Alvarez + J. Weber (officers)", "approval.approved", `2-of-2 officer approvals collected for ${req.title}.`, "PUBLIC", req.id);
        applyApprovalOutcome(ctx, { ...req, status: "approved" }, "approved");
      }
      const approved = await waitFor(() => ctx.getState().batches.find((x) => x.id === batchId)?.state === "APPROVED", 4000);
      if (!approved) {
        step("approve", { state: "failed", note: "Approvals did not reach the 2-of-2 threshold." });
        ctx.setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: nowIso() }));
        return;
      }
      step("approve", { state: "done" });

      /* 4 — settle */
      step("settle", { state: "active" });
      a0.executeBatch(batchId);
      const settled = await waitFor(() => ctx.getState().batches.find((x) => x.id === batchId)?.state === "SETTLED", 8000);
      if (!settled) {
        step("settle", { state: "failed", note: "Settlement is still in flight — check the payroll page." });
        ctx.setDemoRun((d) => ({ ...d, active: false, outcome: "blocked", finishedAt: nowIso() }));
        return;
      }
      step("settle", { state: "done", note: "Settled on the simulated chain; evidence sealed." });
      ctx.setDemoRun((d) => ({ ...d, active: false, outcome: "settled", finishedAt: nowIso() }));
      ctx.toast({ kind: "success", title: "Guided demo complete", body: "Encrypt → policy → approve → settle finished. Evidence sealed, amounts still confidential." });
      ctx.knotPulse(1.6);
      ctx.feedback("success");
    } finally {
      ctx.inflight.end("guided-demo");
    }
  };

  return { guidedPayrollDemo };
}
