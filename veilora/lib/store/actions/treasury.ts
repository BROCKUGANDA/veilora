/* Treasury slice: budgets, policy-bound operations, disclosure grants, policy toggles. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions } from "../types";
import type { FinancialOperation } from "../../types";
import { encryptValue, idempotencyKey, simRef } from "../../simcrypto";
import { validateAmount, validateDurationDays, validateText, sleep } from "../../hardening";
import { settleOperation } from "./approvals";

export function createTreasuryActions(ctx: ActionCtx): Pick<Actions,
  "createBudget" | "createTreasuryOperation" | "grantDisclosure" | "revokeDisclosure" | "togglePolicy"
> {
  const createBudget: Actions["createBudget"] = (b) => {
    if (!ctx.requirePerm("act:treasury.budget")) return;
    if (!ctx.guard()) return;
    const vName = validateText(b.name, "Budget name", { min: 3, max: 80 });
    if (!vName.ok) { ctx.toast({ kind: "critical", title: "Budget not created", body: vName.error }); return; }
    const vAmt = validateAmount(b.amountUsd, "Budget amount");
    if (!vAmt.ok) { ctx.toast({ kind: "critical", title: "Budget not created", body: vAmt.error }); return; }
    if (ctx.getState().budgets.some((x) => x.period === b.period && x.name.toLowerCase() === b.name.trim().toLowerCase())) {
      ctx.toast({ kind: "warning", title: "Duplicate budget", body: `A budget named "${b.name.trim()}" already exists for ${b.period}.` });
      return;
    }
    ctx.commit((p) => ({
      ...p,
      budgets: [...p.budgets, { id: rid("b"), name: b.name.trim(), period: b.period, amountUsd: b.amountUsd, spentUsd: 0, policyVersion: b.policyVersion, classification: "ENCRYPTED" }],
    }));
    ctx.audit("treasury", ctx.currentUser().name, "budget.created", `Budget "${b.name.trim()}" (${b.period}) created, pinned to ${b.policyVersion}.`, "ENCRYPTED");
    ctx.toast({ kind: "success", title: "Budget created", body: "Policy-bound allocation recorded." });
  };

  const createTreasuryOperation: Actions["createTreasuryOperation"] = async (o) => {
    if (!ctx.requirePerm("act:treasury.operate")) return;
    if (!ctx.guard()) return;
    if (!ctx.inflight.begin("treasury-op")) return;
    try {
      const vTitle = validateText(o.title, "Operation title", { min: 3, max: 120 });
      if (!vTitle.ok) { ctx.toast({ kind: "critical", title: "Operation blocked", body: vTitle.error }); return; }
      const vRecv = validateText(o.recipient, "Recipient", { min: 2, max: 80 });
      if (!vRecv.ok) { ctx.toast({ kind: "critical", title: "Operation blocked", body: vRecv.error }); return; }
      const vAmt = validateAmount(o.amountUsd, "Amount");
      if (!vAmt.ok) { ctx.toast({ kind: "critical", title: "Operation blocked", body: vAmt.error }); return; }
      const u = ctx.currentUser();
      const id = rid("op");
      const op: FinancialOperation = {
        id, module: "treasury", title: o.title.trim(), encRef: "pending", amountUsd: o.amountUsd,
        state: "DRAFT", policyVersion: "tr-v1.7", idempotencyKey: idempotencyKey(), createdAt: nowIso(), updatedAt: nowIso(),
      };
      ctx.commit((p) => ({ ...p, operations: [op, ...p.operations] }));
      const ev = await encryptValue(`${o.recipient}:${o.amountUsd}`);
      ctx.commit((p) => ({
        ...p,
        operations: p.operations.map((x) => (x.id === id ? { ...x, encRef: ev.encRef, state: "VALIDATING", updatedAt: nowIso() } : x)),
      }));
      await sleep(500);
      // Emergency pause / inactive member mid-flight: terminate the draft honestly instead of leaving VALIDATING orphaned.
      const mid = ctx.getState();
      if (mid.emergencyPaused || ctx.currentUser().status !== "active") {
        ctx.commit((p) => ({
          ...p,
          operations: p.operations.map((x) => (x.id === id ? { ...x, state: "CANCELLED", updatedAt: nowIso() } : x)),
        }));
        ctx.audit("treasury", "Policy engine", "operation.cancelled", `Operation ${id} cancelled: emergency pause or session change landed mid-flight.`, "PUBLIC", id);
        ctx.toast({ kind: "warning", title: "Operation cancelled", body: "Emergency pause landed mid-flight — operation cancelled cleanly." });
        return;
      }
      const threshold = 5000;
      const needsApproval = o.amountUsd >= threshold;
      ctx.audit("treasury", u.name, "policy_evaluation", `Threshold rule (≥ $${threshold.toLocaleString()} requires approval) → ${needsApproval ? "approval required" : "auto-approved"}.`, "ENCRYPTED", id);
      if (needsApproval) {
        const aprId = rid("apr");
        ctx.commit((p) => ({
          ...p,
          operations: p.operations.map((x) => (x.id === id ? { ...x, state: "PENDING_APPROVAL", updatedAt: nowIso() } : x)),
          approvals: [{
            id: aprId, module: "treasury", title: o.title.trim(),
            context: `Transfer of $${o.amountUsd.toLocaleString()} reference to ${o.recipient} meets the approval threshold — 2-of-2 approval required.`,
            requestedBy: `${u.name} (${u.role})`, requiredCount: 2, decisions: [], status: "pending",
            expiresAt: new Date(Date.now() + 72 * 3600e3).toISOString(), opId: id, createdAt: nowIso(),
          }, ...p.approvals],
        }));
        ctx.toast({ kind: "warning", title: "Approval required", body: "Transfer meets the threshold — 2-of-2 officer approval requested." });
      } else {
        const tx = simRef(id);
        ctx.commit((p) => ({
          ...p,
          operations: p.operations.map((x) => (x.id === id ? { ...x, state: "APPROVED", txRef: tx, updatedAt: nowIso() } : x)),
        }));
        ctx.audit("treasury", u.name, "policy.satisfied", `Operation ${id} auto-authorized below threshold.`, "ENCRYPTED", id);
        settleOperation(ctx, id, tx);
        ctx.toast({ kind: "success", title: "Operation authorized", body: "Threshold satisfied — settling (simulated)." });
        ctx.knotPulse(1);
      }
    } finally {
      ctx.inflight.end("treasury-op");
    }
  };

  const grantDisclosure: Actions["grantDisclosure"] = (d) => {
    if (!ctx.requirePerm("act:disclosure.grant")) return;
    if (!ctx.guard()) return;
    const vDays = validateDurationDays(d.days, "Disclosure duration", 365);
    if (!vDays.ok) { ctx.toast({ kind: "critical", title: "Disclosure blocked", body: vDays.error }); return; }
    const vScope = validateText(d.scope, "Disclosure scope", { min: 3, max: 160 });
    if (!vScope.ok) { ctx.toast({ kind: "critical", title: "Disclosure blocked", body: vScope.error }); return; }
    const vTo = validateText(d.grantedTo, "Grantee", { min: 2, max: 120 });
    if (!vTo.ok) { ctx.toast({ kind: "critical", title: "Disclosure blocked", body: vTo.error }); return; }
    const u = ctx.currentUser();
    const id = rid("dg");
    ctx.commit((p) => ({
      ...p,
      disclosures: [{
        id, scope: d.scope, grantedTo: d.grantedTo, grantedBy: `${u.name} (${u.role})`, createdAt: nowIso(),
        expiresAt: new Date(Date.now() + d.days * 86400e3).toISOString(), status: "active", note: d.note,
      }, ...p.disclosures],
    }));
    ctx.audit("security", u.name, "disclosure.granted", `${d.scope} → ${d.grantedTo} for ${d.days} days. Disclosure itself is recorded.`, "RESTRICTED", id);
    ctx.toast({ kind: "success", title: "Disclosure granted", body: "Authorized until expiry. Revocation is prospective." });
  };

  const revokeDisclosure: Actions["revokeDisclosure"] = (id) => {
    if (!ctx.requirePerm("act:disclosure.grant")) return;
    if (!ctx.guard()) return;
    const d = ctx.getState().disclosures.find((x) => x.id === id);
    if (!d || d.status !== "active") return;
    ctx.commit((p) => ({ ...p, disclosures: p.disclosures.map((x) => (x.id === id ? { ...x, status: "revoked" } : x)) }));
    ctx.audit("security", ctx.currentUser().name, "disclosure.revoked", `Disclosure grant ${id} revoked prospectively. Already-disclosed information cannot be recalled.`, "RESTRICTED", id);
    ctx.toast({ kind: "warning", title: "Disclosure revoked", body: "Future access blocked. Previously disclosed data cannot be recalled." });
  };

  const togglePolicy: Actions["togglePolicy"] = (id) => {
    if (!ctx.requirePerm("act:treasury.budget")) return;
    if (!ctx.guard()) return;
    const pl = ctx.getState().policies.find((x) => x.id === id);
    if (!pl) return;
    ctx.commit((p) => ({ ...p, policies: p.policies.map((x) => (x.id === id ? { ...x, active: !x.active } : x)) }));
    ctx.audit("policy", ctx.currentUser().name, "policy.updated", `${pl.name} ${pl.active ? "deactivated" : "activated"} (version ${pl.version}).`, "PUBLIC", id);
    ctx.toast({ kind: pl.active ? "warning" : "success", title: pl.active ? "Policy deactivated" : "Policy activated", body: `${pl.name} · ${pl.version}` });
  };

  return { createBudget, createTreasuryOperation, grantDisclosure, revokeDisclosure, togglePolicy };
}
