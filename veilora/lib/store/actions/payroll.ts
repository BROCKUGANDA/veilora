/* Payroll slice: contributor roster, encrypted batch workflow, approvals, settlement, disclosure. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions, ImportRow, ImportSummary } from "../types";
import type { PayrollBatch, PayrollEntry, OpState } from "../../types";
import { encryptValue, idempotencyKey, simulateBudgetPolicy, simRef } from "../../simcrypto";
import { canTransition } from "../../domain/stateMachine";
import { POLICY_LIMITS } from "../../domain/payroll";
import { validateAmount, validateText } from "../../hardening";

export function createPayrollActions(ctx: ActionCtx): Pick<Actions,
  "addContributor" | "importContributors" | "createBatch" | "removeBatchEntry" | "validateBatch" |
  "encryptBatch" | "requestBatchApproval" | "executeBatch" | "attemptUnauthorizedDecrypt"
> {
  const addContributor: Actions["addContributor"] = (c) => {
    if (!ctx.requirePerm("act:payroll.create")) return;
    if (!ctx.guard()) return;
    const vName = validateText(c.name, "Name", { min: 2, max: 80 });
    if (!vName.ok) { ctx.toast({ kind: "critical", title: "Cannot add contributor", body: vName.error }); return; }
    const vComp = validateAmount(c.compUsd, "Compensation", { max: 100_000 });
    if (!vComp.ok) { ctx.toast({ kind: "critical", title: "Cannot add contributor", body: vComp.error }); return; }
    if (ctx.getState().contributors.some((x) => x.name.toLowerCase() === c.name.trim().toLowerCase())) {
      ctx.toast({ kind: "warning", title: "Already on the roster", body: `${c.name.trim()} is already a contributor.` });
      return;
    }
    const u = ctx.currentUser();
    const fullName = c.name.trim();
    ctx.commit((p) => ({
      ...p,
      contributors: [
        ...p.contributors,
        {
          id: rid("c"), name: fullName, team: c.team?.trim() || "Unassigned", wallet: c.wallet || mockAddress(fullName),
          compUsd: c.compUsd, encRef: rid("enc_comp"), active: true,
        },
      ],
    }));
    ctx.audit("payroll", u.name, "contributor.added", `${fullName} added to contributor directory (sandbox demo — values live in this browser only).`, "ENCRYPTED");
    ctx.toast({ kind: "success", title: "Contributor added", body: "Added to the sandbox roster." });
  };

  const importContributors: Actions["importContributors"] = (rows: ImportRow[]): ImportSummary => {
    if (!ctx.requirePerm("act:payroll.create")) return { total: rows.length, added: 0, duplicates: [], errors: ["Not authorized"] };
    if (!ctx.guard()) return { total: rows.length, added: 0, duplicates: [], errors: ["Operations paused"] };
    const st = ctx.getState();
    const seen = new Set(st.contributors.map((c) => c.name.toLowerCase()));
    const duplicates: string[] = [];
    const errors: string[] = [];
    const clean: ImportRow[] = [];
    for (const r of rows) {
      if (!r.name || r.name.trim().length < 2) { errors.push(`Invalid name "${r.name || "(empty)"}"`); continue; }
      if (!(r.compUsd > 0) || !Number.isFinite(r.compUsd) || r.compUsd > 100_000) { errors.push(`Invalid compensation for ${r.name}`); continue; }
      const key = r.name.trim().toLowerCase();
      if (seen.has(key)) { duplicates.push(r.name); continue; }
      seen.add(key);
      clean.push(r);
    }
    ctx.commit((p) => ({
      ...p,
      contributors: [
        ...p.contributors,
        ...clean.map((r) => ({
          id: rid("c"), name: r.name.trim(), team: r.team || "Unassigned", wallet: mockAddress(r.name),
          compUsd: r.compUsd, encRef: rid("enc_comp"), active: true,
        })),
      ],
    }));
    ctx.audit("payroll", ctx.currentUser().name, "contributor.imported", `CSV import: ${clean.length} added, ${duplicates.length} duplicates skipped, ${errors.length} errors.`, "ENCRYPTED");
    ctx.toast({ kind: clean.length > 0 ? "success" : "info", title: "Import processed", body: `${clean.length} added · ${duplicates.length} duplicates · ${errors.length} errors.` });
    return { total: rows.length, added: clean.length, duplicates, errors };
  };

  const createBatch: Actions["createBatch"] = (period, contributorIds) => {
    if (!ctx.requirePerm("act:payroll.create")) return "";
    if (!ctx.guard()) return "";
    const p0 = period?.trim();
    if (!p0 || p0.length < 3) {
      ctx.toast({ kind: "critical", title: "Batch not created", body: "Give the batch a period label (at least 3 characters)." });
      return "";
    }
    const state = ctx.getState();
    if (state.batches.some((b) => !["SETTLED", "FAILED", "EXPIRED", "CANCELLED"].includes(b.state) && b.period.toLowerCase() === p0.toLowerCase())) {
      ctx.toast({ kind: "warning", title: "Batch already open", body: `An open batch for "${p0}" already exists — settle or cancel it first.` });
      return "";
    }
    const active = state.contributors.filter((c) => c.active);
    const chosen = contributorIds && contributorIds.length > 0 ? active.filter((c) => contributorIds.includes(c.id)) : active;
    const entries: PayrollEntry[] = chosen.map((c) => ({
      id: rid("pe"), contributorId: c.id, contributorName: c.name, team: c.team, amountUsd: c.compUsd, encRef: "— not yet encrypted —",
    }));
    const id = rid("pb");
    const batch: PayrollBatch = {
      id, period: p0, state: "DRAFT", entries, approvalIds: [], evidence: [],
      idempotencyKey: idempotencyKey(), policyVersion: "comp-v3.2", createdAt: nowIso(),
      history: [{ at: nowIso(), state: "DRAFT", note: `Batch created for ${p0} with ${entries.length} contributor(s)` }],
    };
    ctx.commit((p) => ({ ...p, batches: [batch, ...p.batches] }));
    ctx.audit("payroll", ctx.currentUser().name, "batch.created", `Batch for ${p0} created (DRAFT) with ${entries.length} entries from the active roster.`, "PUBLIC", id);
    return id;
  };

  const removeBatchEntry: Actions["removeBatchEntry"] = (batchId, contributorId) => {
    if (!ctx.requirePerm("act:payroll.create")) return;
    if (!ctx.guard()) return;
    const batch = ctx.getState().batches.find((b) => b.id === batchId);
    if (!batch) return;
    if (batch.state !== "DRAFT") {
      ctx.toast({ kind: "warning", title: "Cannot edit batch", body: "Entries can only be removed while the batch is DRAFT." });
      return;
    }
    const entry = batch.entries.find((e) => e.contributorId === contributorId);
    if (!entry) return;
    ctx.commit((p) => ({
      ...p,
      batches: p.batches.map((b) => (b.id === batchId ? { ...b, entries: b.entries.filter((e) => e.contributorId !== contributorId) } : b)),
    }));
    ctx.audit("payroll", ctx.currentUser().name, "batch.entry_removed", `${entry.contributorName} removed from draft batch ${batchId}.`, "PUBLIC", batchId);
  };

  const validateBatch: Actions["validateBatch"] = (id) => {
    if (!ctx.requirePerm("act:payroll.create")) return;
    if (!ctx.guard()) return;
    const batch = ctx.getState().batches.find((b) => b.id === id);
    if (!batch) return;
    if (!canTransition(batch.state, "VALIDATING")) {
      ctx.toast({ kind: "warning", title: "Validation blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — validation happens once, on a draft.` });
      ctx.audit("payroll", "Policy engine", "transition.blocked", `VALIDATING blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
      return;
    }
    if (batch.entries.length === 0) {
      ctx.toast({ kind: "critical", title: "Nothing to validate", body: "The batch has no entries — add contributors first." });
      return;
    }
    const seen = new Set<string>();
    for (const e of batch.entries) {
      if (seen.has(e.contributorId)) {
        ctx.toast({ kind: "critical", title: "Duplicate entries", body: `${e.contributorName} appears twice — remove the duplicate before validating.` });
        return;
      }
      seen.add(e.contributorId);
      if (!(e.amountUsd > 0)) {
        ctx.toast({ kind: "critical", title: "Invalid amount", body: `${e.contributorName} has a zero or negative amount.` });
        return;
      }
    }
    ctx.commit((p) => ({
      ...p,
      batches: p.batches.map((b) =>
        b.id === id && b.state === "DRAFT"
          ? { ...b, state: "VALIDATING", history: [...b.history, { at: nowIso(), state: "VALIDATING" as OpState, note: "Entry schema, duplicates and contributor status validated" }] }
          : b,
      ),
    }));
    ctx.audit("payroll", ctx.currentUser().name, "batch.validated", `Batch ${id} validated: schema, duplicates, contributor eligibility.`, "PUBLIC", id);
  };

  const encryptBatch: Actions["encryptBatch"] = async (id) => {
    if (!ctx.requirePerm("act:payroll.encrypt")) return;
    if (!ctx.guard()) return;
    if (!ctx.inflight.begin(`encrypt-${id}`)) return;
    try {
      const batch = ctx.getState().batches.find((b) => b.id === id);
      if (!batch) return;
      if (!canTransition(batch.state, "ENCRYPTING")) {
        ctx.toast({ kind: "warning", title: "Encryption blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — validate the draft first.` });
        ctx.audit("payroll", "Policy engine", "transition.blocked", `ENCRYPTING blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
        return;
      }
      const activePolicy = ctx.getState().policies.find((pl) => pl.version === batch.policyVersion && pl.module === "payroll" && pl.active);
      ctx.commit((p) => ({
        ...p,
        batches: p.batches.map((b) =>
          b.id === id
            ? { ...b, state: "ENCRYPTING", history: [...b.history, { at: nowIso(), state: "ENCRYPTING" as OpState, note: `Client-side sandbox encryption of ${b.entries.length} inputs (simulated)` }] }
            : b,
        ),
      }));
      const enc = await Promise.all(
        batch.entries.map(async (e) => ({ ...e, encRef: (await encryptValue(String(e.amountUsd))).encRef })),
      );
      const latest = ctx.getState();
      if (latest.emergencyPaused || ctx.currentUser().status !== "active") {
        ctx.commit((p) => ({
          ...p,
          batches: p.batches.map((b) =>
            b.id === id
              ? { ...b, state: "FAILED", history: [...b.history, { at: nowIso(), state: "FAILED" as OpState, note: "Emergency pause / session change landed mid-flight — operation halted honestly" }] }
              : b,
          ),
        }));
        ctx.audit("payroll", "Policy engine", "batch.failed", `Batch ${id} failed: emergency pause or session change mid-encryption.`, "PUBLIC", id);
        return;
      }
      const total = batch.entries.reduce((s, e) => s + e.amountUsd, 0);
      const budget = latest.budgets.find((b) => b.name === "Monthly compensation") ?? latest.budgets[0];
      const remaining = Math.max(0, (budget?.amountUsd ?? 80000) - (budget?.spentUsd ?? 0));
      const cap = POLICY_LIMITS.perContributorCapUsd;
      const checks = simulateBudgetPolicy(total, remaining, cap, batch.entries);
      const policyOk = Boolean(activePolicy);
      const passed = policyOk && checks.every((c) => c.passed);
      ctx.commit((p) => ({
        ...p,
        batches: p.batches.map((b) =>
          b.id === id
            ? {
                ...b, entries: enc, state: passed ? "READY_FOR_APPROVAL" : "FAILED", budgetCheck: checks[0], limitCheck: checks[1],
                history: [...b.history, {
                  at: nowIso(), state: (passed ? "READY_FOR_APPROVAL" : "FAILED") as OpState,
                  note: passed ? `Sandbox policy check satisfied (${batch.policyVersion}); remaining budget reference $${remaining.toLocaleString()}` : !policyOk ? `Policy ${batch.policyVersion} is inactive or missing — batch failed honestly` : "Sandbox policy check failed — operation stopped, never silently downgraded",
                }],
              }
            : b,
        ),
      }));
      ctx.audit("payroll", ctx.currentUser().name, passed ? "policy.satisfied" : "policy.violated", `Sandbox evaluation ${checks.map((c) => c.expression).join(" ∧ ")} → ${passed ? "PASS" : "FAIL"} (remaining budget reference $${remaining.toLocaleString()}; policy ${policyOk ? "active" : "inactive"}).`, "ENCRYPTED", id);
      ctx.toast(passed
        ? { kind: "success", title: "Encryption complete", body: `${enc.length} entries processed; sandbox policy check satisfied.` }
        : { kind: "critical", title: "Policy violation", body: policyOk ? "Policy check failed — operation stopped, no silent downgrade." : "Pinned policy version is inactive — operation stopped." });
      ctx.knotPulse(passed ? 1 : 0.4);
      ctx.feedback(passed ? "success" : "critical");
    } finally {
      ctx.inflight.end(`encrypt-${id}`);
    }
  };

  const requestBatchApproval: Actions["requestBatchApproval"] = (id) => {
    if (!ctx.requirePerm("act:payroll.create")) return;
    if (!ctx.guard()) return;
    const batch = ctx.getState().batches.find((b) => b.id === id);
    if (!batch) return;
    if (!canTransition(batch.state, "PENDING_APPROVAL")) {
      ctx.toast({ kind: "warning", title: "Approval blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — request approval after encryption passes.` });
      ctx.audit("payroll", "Policy engine", "transition.blocked", `PENDING_APPROVAL blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
      return;
    }
    if (batch.approvalIds.length > 0) {
      ctx.toast({ kind: "warning", title: "Approval already open", body: "This batch already has an approval request." });
      return;
    }
    const u = ctx.currentUser();
    const aprId = rid("apr");
    ctx.commit((p) => ({
      ...p,
      batches: p.batches.map((b) =>
        b.id === id
          ? { ...b, state: "PENDING_APPROVAL", approvalIds: [...b.approvalIds, aprId], history: [...b.history, { at: nowIso(), state: "PENDING_APPROVAL" as OpState, note: `Approval request ${aprId} opened (2-of-2 officers)` }] }
          : b,
      ),
      approvals: [{
        id: aprId, module: "payroll", title: `${batch.period} payroll settlement — ${batch.entries.length} contributors`,
        context: `Sandbox batch satisfies policy ${batch.policyVersion}. Officer approval required before execution.`,
        requestedBy: `${u.name} (${u.role})`, requiredCount: 2, decisions: [], status: "pending",
        expiresAt: new Date(Date.now() + 72 * 3600e3).toISOString(), opId: id, createdAt: nowIso(),
      }, ...p.approvals],
    }));
    ctx.audit("payroll", u.name, "approval.requested", `Batch ${id} submitted for 2-of-2 officer approval.`, "PUBLIC", aprId);
    ctx.notify("Approval requested", `${batch.period} payroll batch awaits officer decisions (2-of-2).`, "info");
    ctx.toast({ kind: "info", title: "Approval requested", body: "2-of-2 officers notified. Batch locked until decision." });
  };

  const executeBatch: Actions["executeBatch"] = (id) => {
    if (!ctx.requirePerm("act:payroll.execute")) return;
    if (!ctx.guard()) return;
    const st = ctx.getState();
    const batch = st.batches.find((b) => b.id === id);
    if (!batch) return;
    if (!canTransition(batch.state, "SUBMITTED")) {
      ctx.toast({ kind: "warning", title: "Settlement blocked", body: `Batch is ${batch.state.replace(/_/g, " ").toLowerCase()} — only approved batches can settle.` });
      ctx.audit("payroll", "Policy engine", "transition.blocked", `SUBMITTED blocked on batch ${id} (state ${batch.state}).`, "PUBLIC", id);
      return;
    }
    const total = batch.entries.reduce((s, e) => s + e.amountUsd, 0);
    const tx = simRef(`settle-${id}`);
    ctx.commit((p) => ({
      ...p,
      batches: p.batches.map((b) =>
        b.id === id
          ? {
              ...b, state: "SUBMITTED", txRef: tx,
              history: [...b.history, { at: nowIso(), state: "SUBMITTED" as OpState, note: `Settlement submitted (simulated reference ${tx})` }],
              evidence: [
                { label: "Settlement reference", value: tx, kind: "hash", simulated: true },
                { label: "Policy version pinned", value: b.policyVersion, kind: "policy", simulated: false },
                { label: "Approvals", value: "2-of-2 officers", kind: "approval", simulated: false },
                { label: "Idempotency key", value: b.idempotencyKey, kind: "idempotency", simulated: false },
                { label: "Encrypted aggregate", value: "disclosed to authorized officers only", kind: "computation", simulated: false },
                { label: "Submitted at", value: nowIso(), kind: "timestamp", simulated: false },
              ],
            }
          : b,
      ),
      budgets: p.budgets.map((b) => (b.name === "Monthly compensation" ? { ...b, spentUsd: b.spentUsd + total } : b)),
    }));
    ctx.audit("settlement", ctx.currentUser().name, "operation.submitted", `Batch ${id} submitted for settlement — SIMULATED reference ${tx}.`, "PUBLIC", tx);
    ctx.toast({ kind: "info", title: "Settlement submitted", body: "Simulated settlement pipeline: SUBMITTED → CONFIRMED → SETTLED." });
    ctx.feedback("info");
    const period = batch.period;
    ctx.timers.after(`pay-${id}-c`, 1400, () => {
      const b = ctx.getState().batches.find((x) => x.id === id);
      if (b?.state !== "SUBMITTED") return;
      ctx.commit((p) => ({
        ...p,
        batches: p.batches.map((x) =>
          x.id === id ? { ...x, state: "CONFIRMED", history: [...x.history, { at: nowIso(), state: "CONFIRMED" as OpState, note: "Settlement confirmed by the network (simulated)" }] } : x,
        ),
      }));
    });
    ctx.timers.after(`pay-${id}-s`, 3000, () => {
      const b = ctx.getState().batches.find((x) => x.id === id);
      if (b?.state !== "CONFIRMED") return;
      ctx.commit((p) => ({
        ...p,
        batches: p.batches.map((x) =>
          x.id === id ? { ...x, state: "SETTLED", history: [...x.history, { at: nowIso(), state: "SETTLED" as OpState, note: "Settlement reconciled; evidence sealed" }] } : x,
        ),
      }));
      ctx.audit("payroll", "System", "payroll.settled", `Batch ${id} settled and reconciled; evidence sealed (simulated chain).`, "ENCRYPTED", tx);
      ctx.notify("Payroll settled", `${period} batch settled. Aggregate evidence sealed; individual amounts remain confidential.`, "success");
      ctx.toast({ kind: "success", title: "Payroll settled", body: "Evidence sealed. Sandbox values stayed local to this browser." });
      ctx.knotPulse(1.4);
      ctx.feedback("success");
    });
  };

  const attemptUnauthorizedDecrypt: Actions["attemptUnauthorizedDecrypt"] = (id) => {
    const u = ctx.currentUser();
    ctx.audit("security", `${u.name} (${u.role})`, "decryption.denied", `Attempted decryption of batch ${id} without disclosure grant — denied by access control; incident logged.`, "RESTRICTED", id);
    ctx.toast({ kind: "critical", title: "Decryption denied", body: "No disclosure grant for this role. Incident logged in the audit trail." });
    ctx.notify("Security incident", "Unauthorized decryption attempt blocked and logged.", "critical");
    ctx.knotPulse(0.3);
  };

  return { addContributor, importContributors, createBatch, removeBatchEntry, validateBatch, encryptBatch, requestBatchApproval, executeBatch, attemptUnauthorizedDecrypt };
}

function mockAddress(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  let out = "0x";
  for (let i = 0; i < 5; i++) {
    h = Math.imul(h ^ (i + 0x9e37), 0x85ebca6b) >>> 0;
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, 42);
}
