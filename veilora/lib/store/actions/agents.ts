/* Agents slice: mandates, operations, human approval gates, limits and revocation. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions } from "../types";
import type { FinancialOperation } from "../../types";
import { idempotencyKey, simRef } from "../../simcrypto";
import { validateAmount, validateText } from "../../hardening";

export function createAgentsActions(ctx: ActionCtx): Pick<Actions, "createAgent" | "setAgentStatus" | "agentPrepare"> {
  const createAgent: Actions["createAgent"] = (a) => {
    if (!ctx.requirePerm("act:agents.manage")) return;
    if (!ctx.guard()) return;
    const vName = validateText(a.name, "Agent name", { min: 2, max: 60 });
    if (!vName.ok) { ctx.toast({ kind: "critical", title: "Agent not created", body: vName.error }); return; }
    const vPurpose = validateText(a.purpose, "Purpose", { min: 3, max: 200 });
    if (!vPurpose.ok) { ctx.toast({ kind: "critical", title: "Agent not created", body: vPurpose.error }); return; }
    const vSpend = validateAmount(a.spendLimitUsd, "Lifetime spend limit", { max: 1_000_000 });
    if (!vSpend.ok) { ctx.toast({ kind: "critical", title: "Agent not created", body: vSpend.error }); return; }
    const vTx = validateAmount(a.txLimitUsd, "Per-transaction limit", { max: 1_000_000 });
    if (!vTx.ok) { ctx.toast({ kind: "critical", title: "Agent not created", body: vTx.error }); return; }
    const exp = new Date(a.expiresAt).getTime();
    if (!Number.isFinite(exp) || exp <= Date.now()) {
      ctx.toast({ kind: "critical", title: "Agent not created", body: "The mandate expiry must be a valid future date." });
      return;
    }
    const id = rid("ag");
    ctx.commit((p) => ({
      ...p,
      agents: [{
        id, name: a.name.trim(), purpose: a.purpose.trim(), mandate: ["operation.propose"], capabilities: a.capabilities,
        spendLimitUsd: a.spendLimitUsd, spentUsd: 0, txLimitUsd: a.txLimitUsd, requiresHumanApproval: a.requiresHumanApproval,
        status: "active", expiresAt: new Date(exp).toISOString(), executions: [],
      }, ...p.agents],
    }));
    ctx.audit("agents", ctx.currentUser().name, "agent.created", `${a.name.trim()} registered with explicit mandate envelope; no wallet or decryption access granted by default.`, "PUBLIC", id);
    ctx.toast({ kind: "success", title: "Agent created", body: "Mandate-bound. No unrestricted wallet or decryption access." });
  };

  const setAgentStatus: Actions["setAgentStatus"] = (id, status) => {
    if (!ctx.requirePerm("act:agents.manage")) return;
    if (!ctx.guard()) return;
    const agent = ctx.getState().agents.find((a) => a.id === id);
    if (!agent) return;
    if (agent.status === status) return;
    if (agent.status === "revoked") {
      ctx.toast({ kind: "warning", title: "Revocation is terminal", body: "A revoked agent cannot be re-activated — create a new mandate instead." });
      ctx.audit("agents", ctx.currentUser().name, "agent.status_blocked", `${agent.name} is revoked; reactivation blocked (revocation is terminal).`, "PUBLIC", id);
      return;
    }
    if (status === "active" && agent.status !== "paused") {
      ctx.toast({ kind: "warning", title: "Invalid transition", body: `Agent cannot move from ${agent.status} to active.` });
      return;
    }
    ctx.commit((p) => ({ ...p, agents: p.agents.map((a) => (a.id === id ? { ...a, status } : a)) }));
    ctx.audit("agents", ctx.currentUser().name, "agent.status", `${agent.name} → ${status.toUpperCase()}. Revocation is prospective; prior executions remain evidence.`, "PUBLIC", id);
    ctx.toast({
      kind: status === "revoked" ? "warning" : "info",
      title: `Agent ${status}`,
      body: status === "revoked" ? "Future operations blocked; execution history retained as evidence." : undefined,
    });
  };

  const agentPrepare: Actions["agentPrepare"] = (agentId, op) => {
    if (!ctx.requirePerm("act:agents.operate")) return;
    if (!ctx.guard()) return;
    const st = ctx.getState();
    const agent = st.agents.find((a) => a.id === agentId);
    if (!agent) return;
    const execId = rid("ae");
    const actor = `${agent.name} (autonomous)`;
    const vAmt = validateAmount(op.amountUsd, "Operation amount", { max: 1_000_000 });
    const reject = (detail: string, action: string, auditModule: string, classification: "PUBLIC" | "RESTRICTED") => {
      ctx.commit((p) => ({
        ...p,
        agents: p.agents.map((a) => (a.id === agentId ? { ...a, executions: [{ id: execId, action: op.action, detail, state: "rejected", at: nowIso() }, ...a.executions] } : a)),
      }));
      ctx.audit(auditModule, "Policy engine", action, detail, classification, agentId);
      ctx.toast({ kind: "critical", title: "Operation blocked", body: detail });
    };
    if (!vAmt.ok) { reject(`Blocked — ${vAmt.error}`, "operation.blocked", "agents", "PUBLIC"); return; }
    if (agent.status !== "active") { reject(`Blocked — agent is ${agent.status}.`, "mandate.violation", "agents", "RESTRICTED"); return; }
    if (agent.expiresAt && Date.now() > new Date(agent.expiresAt).getTime()) {
      ctx.commit((p) => ({
        ...p,
        agents: p.agents.map((a) => (a.id === agentId ? {
          ...a, status: "revoked",
          executions: [{ id: execId, action: op.action, detail: "Blocked — mandate expired; agent auto-revoked.", state: "rejected", at: nowIso() }, ...a.executions],
        } : a)),
      }));
      ctx.audit("agents", "Policy engine", "mandate.expired", `${agent.name} mandate expired — auto-revoked; operation blocked.`, "PUBLIC", agentId);
      ctx.toast({ kind: "critical", title: "Mandate expired", body: "The agent mandate elapsed — auto-revoked." });
      return;
    }
    // Per-transaction limit checked before lifetime limit.
    if (op.amountUsd > agent.txLimitUsd) {
      reject(`Mandate limits rejected ${op.action} ($${op.amountUsd.toLocaleString()} exceeds per-transaction limit $${agent.txLimitUsd.toLocaleString()}).`, "mandate.violation", "security", "RESTRICTED");
      ctx.notify("Mandate limits enforced", `${agent.name} attempted an out-of-mandate operation — rejected.`, "critical");
      ctx.knotPulse(0.4);
      ctx.feedback("critical");
      return;
    }
    if (agent.spentUsd + op.amountUsd > agent.spendLimitUsd) {
      reject(`Mandate limits rejected ${op.action} ($${(agent.spentUsd + op.amountUsd).toLocaleString()} exceeds lifetime limit $${agent.spendLimitUsd.toLocaleString()}).`, "mandate.violation", "security", "RESTRICTED");
      ctx.notify("Mandate limits enforced", `${agent.name} attempted an out-of-mandate operation — rejected.`, "critical");
      ctx.knotPulse(0.4);
      ctx.feedback("critical");
      return;
    }
    if (agent.requiresHumanApproval) {
      const opId = rid("op");
      const aprId = rid("apr");
      const at = nowIso();
      const newOp: FinancialOperation = {
        id: opId, module: "agents", title: `Agent ${op.action}`, encRef: rid("enc_op"), amountUsd: op.amountUsd,
        state: "PENDING_APPROVAL", policyVersion: "agent-v1.1", idempotencyKey: idempotencyKey(),
        createdAt: at, updatedAt: at, agentId: agent.id, executionId: execId,
      };
      ctx.commit((p) => ({
        ...p,
        agents: p.agents.map((a) => (a.id === agentId ? {
          ...a,
          executions: [{ id: execId, action: op.action, detail: `${op.justification || "Prepared operation"} — mandate check passed; human approval gate engaged.`, state: "awaiting_approval", at }, ...a.executions],
        } : a)),
        approvals: [{
          id: aprId, module: "agents", title: `Agent ${op.action} — $${op.amountUsd.toLocaleString()} reference`,
          context: op.justification || "Prepared within mandate; human approval gate engaged.",
          requestedBy: actor, requiredCount: 2, decisions: [], status: "pending",
          expiresAt: new Date(Date.now() + 72 * 3600e3).toISOString(), opId, createdAt: at,
        }, ...p.approvals],
        operations: [newOp, ...p.operations],
      }));
      ctx.audit("agents", actor, "policy_evaluation", `Mandate limits satisfied for ${op.action}; human approval gate engaged (${aprId}).`, "ENCRYPTED", agentId);
      ctx.notify("Agent gate triggered", `${agent.name} requires officer approval for ${op.action}.`, "warning");
      ctx.toast({ kind: "warning", title: "Human approval required", body: "Mandate check passed — escalated to 2-of-2 officers." });
      return;
    }
    const tx = simRef(execId);
    ctx.commit((p) => ({
      ...p,
      agents: p.agents.map((a) => (a.id === agentId ? {
        ...a, spentUsd: a.spentUsd + op.amountUsd,
        executions: [{ id: execId, action: op.action, detail: `${op.justification || "Prepared operation"} — executed within mandate.`, state: "executed", txRef: tx, at: nowIso() }, ...a.executions],
      } : a)),
    }));
    ctx.audit("agents", actor, "operation.executed", `${op.action} executed within mandate (SIMULATED ${tx}).`, "PUBLIC", tx);
    ctx.toast({ kind: "success", title: "Executed within mandate", body: "Settlement simulated; evidence recorded." });
    ctx.knotPulse(1);
  };

  return { createAgent, setAgentStatus, agentPrepare };
}
