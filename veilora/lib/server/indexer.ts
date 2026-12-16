/* Reorg-aware BSC testnet log indexer: reconciles batches, approvals, grants, disclosures and evidence.
   Never marks a batch SETTLED before CONFIRMATIONS confirmations. */
import { keccak256, stringToBytes, type Abi, type Address, type Log } from "viem";
import { CONTRACT_ABIS, type ContractAbiName } from "@/lib/chain/abis";
import { DEPLOYMENT, type ContractName } from "@/lib/chain/deployment";
import { getChainClient } from "./chain";
import { log } from "./log";
import {
  addDisclosure,
  getApprovalByChainRequestAnyOrg,
  getBatchByChainIdAnyOrg,
  getGrantAllocationAnyOrg,
  getState,
  insertBatch,
  insertDecision,
  insertEvidence,
  insertGrantProgram,
  listDecisions,
  listDisclosures,
  setState,
  updateApproval,
  updateBatch,
  updateGrantAllocation,
  upsertApproval,
  upsertGrantAllocation,
} from "./repo";
import { emitEvent } from "./webhooks";

export const CONFIRMATIONS = 3;

const HASH_LABELS: Record<string, string> = {};
for (const label of ["payroll", "treasury", "grants", "procurement", "agents", "disclosure", "settled", "policy_verdict", "withdrawal", "grant_disbursed", "winning_amount_disclosed", "agent_execution"]) {
  HASH_LABELS[keccak256(stringToBytes(label)).toLowerCase()] = label;
}
function labelOf(hash: unknown): string {
  const key = String(hash ?? "").toLowerCase();
  return HASH_LABELS[key] ?? key;
}

export interface SyncResult {
  fromBlock: string;
  toBlock: string;
  processed: number;
  lastBlock: string;
}

interface DecodedEvent {
  contract: ContractName;
  eventName: string;
  args: Record<string, unknown>;
  txHash: `0x${string}` | null;
  blockNumber: number;
  logIndex: number;
}

function toArgs(args: unknown): Record<string, unknown> {
  return args && typeof args === "object" ? (args as unknown as Record<string, unknown>) : {};
}

export async function syncIndexer(): Promise<SyncResult> {
  const client = getChainClient();
  const deployed = DEPLOYMENT.status === "deployed" ? DEPLOYMENT.contracts : {};
  const entries = Object.entries(deployed).filter(([, addr]) => typeof addr === "string" && addr.length > 0) as [ContractName, Address][];
  const deployBlock = BigInt(DEPLOYMENT.blockNumber ?? "0");
  const latest = await client.getBlockNumber();
  const empty: SyncResult = { fromBlock: deployBlock.toString(), toBlock: deployBlock.toString(), processed: 0, lastBlock: getState("last_block") ?? "0" };
  if (latest < BigInt(CONFIRMATIONS) || entries.length === 0) return empty;
  const safeBlock = latest - BigInt(CONFIRMATIONS);
  if (safeBlock < deployBlock) return empty;

  let lastBlock = getState("last_block") ? BigInt(getState("last_block")!) : deployBlock - 1n;
  const lastHash = getState("last_block_hash") ?? "";

  // Reorg detection: if the stored canonical block hash no longer matches, rewind 12 blocks and re-process.
  if (lastHash && lastBlock >= deployBlock) {
    try {
      const canonical = await client.getBlock(lastBlock);
      if ((canonical.hash ?? "") !== lastHash) {
        const rewound = lastBlock > 12n ? lastBlock - 12n : 0n;
        lastBlock = rewound > deployBlock ? rewound - 1n : deployBlock - 1n;
        setState("last_block_hash", "");
      }
    } catch {
      return empty;
    }
  }

  const fromBlock = lastBlock + 1n > deployBlock ? lastBlock + 1n : deployBlock;
  if (fromBlock > safeBlock) return { ...empty, fromBlock: fromBlock.toString(), toBlock: safeBlock.toString() };

  // Public BSC RPCs cap eth_getLogs block ranges (e.g. 10k blocks); query in
  // bounded windows so cold starts and catch-up syncs stay within provider limits.
  const MAX_LOG_RANGE = 5000n;
  const events: DecodedEvent[] = [];
  for (let chunkStart = fromBlock; chunkStart <= safeBlock; chunkStart += MAX_LOG_RANGE) {
    const chunkEnd = chunkStart + MAX_LOG_RANGE - 1n > safeBlock ? safeBlock : chunkStart + MAX_LOG_RANGE - 1n;
    for (const [contractName, address] of entries) {
      const abiName = contractName as ContractAbiName;
      const abi = CONTRACT_ABIS[abiName];
      if (!abi) continue;
      let logs: Log[] = [];
      try {
        logs = await client.getLogs({ address, fromBlock: chunkStart, toBlock: chunkEnd });
      } catch {
        throw new Error(`RPC unavailable while fetching logs for ${contractName}`);
      }
      if (logs.length === 0) continue;
      const parsed = parseAllEvents(abi as unknown as Abi, logs);
      for (const ev of parsed) {
        if (!ev.eventName) continue;
        events.push({
          contract: contractName,
          eventName: ev.eventName,
          args: toArgs(ev.args),
          txHash: (ev.transactionHash ?? null) as `0x${string}` | null,
          blockNumber: Number(ev.blockNumber ?? 0),
          logIndex: Number(ev.logIndex ?? 0),
        });
      }
    }
  }
  events.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);

  let processed = 0;
  for (const ev of events) {
    applyEvent(ev);
    processed += 1;
  }

  try {
    const head = await client.getBlock(safeBlock);
    setState("last_block", safeBlock.toString());
    setState("last_block_hash", head.hash ?? "");
  } catch {
    setState("last_block", safeBlock.toString());
  }
  return { fromBlock: fromBlock.toString(), toBlock: safeBlock.toString(), processed, lastBlock: safeBlock.toString() };
}

import { parseEventLogs } from "viem";
function parseAllEvents(abi: Abi, logs: Log[]) {
  return parseEventLogs({ abi, logs });
}

function applyEvent(ev: DecodedEvent): void {
  const a = ev.args;
  const txHash = ev.txHash;
  const nowIso = new Date().toISOString();
  const orgIdOf = (v: unknown) => String(v ?? "").toLowerCase();

  if (ev.contract === "VeilAuditRegistry" && ev.eventName === "EvidenceRecorded") {
    const ts = Number(a.timestamp ?? 0);
    insertEvidence({
      orgId: orgIdOf(a.orgId),
      module: labelOf(a.module),
      action: `evidence.${labelOf(a.evidenceType)}`,
      actor: typeof a.actor === "string" ? a.actor : null,
      classification: "PUBLIC",
      payloadHash: typeof a.payloadHash === "string" ? a.payloadHash : null,
      txHash,
      chainBlock: ev.blockNumber,
      logIndex: ev.logIndex,
      detail: JSON.stringify({
        evidenceId: String(a.id ?? ""),
        opId: a.opId ?? null,
        policyVersion: typeof a.policyVersion === "string" ? labelOf(a.policyVersion) : null,
        refHandle: a.refHandle ?? null,
      }),
      createdAt: ts > 0 ? new Date(ts * 1000).toISOString() : nowIso,
    });
    return;
  }

  if (ev.contract === "VeilApprovalManager") {
    if (ev.eventName === "RequestCreated") {
      const requestId = Number(a.requestId);
      const orgId = orgIdOf(a.orgId);
      const module = labelOf(a.module);
      const expiresAtTs = Number(a.expiresAt ?? 0);
      const opId = String(a.opId ?? "");
      upsertApproval({
        orgId,
        chainRequestId: requestId,
        module,
        opId,
        chainBatchId: module === "payroll" && /^0x0{0,56}[0-9a-f]{1,8}$/i.test(opId) ? Number(BigInt(opId)) : null,
        requiredCount: Number(a.requiredCount ?? 0),
        status: "pending",
        expiresAt: expiresAtTs > 0 ? new Date(expiresAtTs * 1000).toISOString() : null,
        txHash,
      });
      return;
    }
    if (ev.eventName === "DecisionRecorded") {
      const requestId = Number(a.requestId);
      const approval = getApprovalByChainRequestAnyOrg(requestId);
      if (!approval) return;
      insertDecision({
        approvalId: approval.id,
        wallet: String(a.approver ?? ""),
        decision: a.approve ? "approved" : "rejected",
        txHash,
        decidedAt: nowIso,
      });
      const count = listDecisions(approval.id).length;
      updateApproval(approval.org_id, requestId, { approval_count: count });
      return;
    }
    if (ev.eventName === "RequestFinalized") {
      const requestId = Number(a.requestId);
      const approval = getApprovalByChainRequestAnyOrg(requestId);
      if (!approval) return;
      updateApproval(approval.org_id, requestId, { status: a.approved ? "approved" : "rejected" });
      emitEvent(approval.org_id, "approval.decided", {
        requestId,
        approved: Boolean(a.approved),
        module: approval.module,
        txHash,
      });
      return;
    }
    if (ev.eventName === "RequestExpired") {
      const requestId = Number(a.requestId);
      const approval = getApprovalByChainRequestAnyOrg(requestId);
      if (approval) updateApproval(approval.org_id, requestId, { status: "expired" });
      return;
    }
  }

  if (ev.contract === "VeilPayrollManager") {
    if (ev.eventName === "BatchCreated") {
      const batchId = Number(a.batchId);
      const existing = getBatchByChainIdAnyOrg(batchId);
      if (!existing) {
        // Stub until sync endpoint supplies the human-readable period label (hash stays visible on-chain).
        insertBatch({
          orgId: orgIdOf(a.orgId),
          chainBatchId: batchId,
          period: String(a.period ?? ""),
          policyId: typeof a.policyId === "string" ? a.policyId : null,
          policyVersion: typeof a.policyVersion === "string" ? a.policyVersion : null,
          state: "CREATED",
          creator: typeof a.creator === "string" ? a.creator : null,
          totalHandle: typeof a.totalHandle === "string" ? a.totalHandle : null,
          txCreated: txHash,
        });
      }
      return;
    }
    if (ev.eventName === "PolicyVerdictFinalized") {
      const batchId = Number(a.batchId);
      const batch = getBatchByChainIdAnyOrg(batchId);
      if (!batch) return;
      const passed = Boolean(a.budgetPassed) && Boolean(a.capPassed);
      updateBatch(batch.org_id, batchId, {
        state: passed ? "POLICY_CHECKED" : "POLICY_FAILED",
        budget_passed: a.budgetPassed ? 1 : 0,
        cap_passed: a.capPassed ? 1 : 0,
        tx_verdict: txHash,
      });
      return;
    }
    if (ev.eventName === "BatchApprovalRequested") {
      const batchId = Number(a.batchId);
      const batch = getBatchByChainIdAnyOrg(batchId);
      if (!batch) return;
      updateBatch(batch.org_id, batchId, {
        approval_request_id: Number(a.requestId),
        state: "PENDING_APPROVAL",
      });
      return;
    }
    if (ev.eventName === "BatchSettled") {
      const batchId = Number(a.batchId);
      const batch = getBatchByChainIdAnyOrg(batchId);
      if (!batch) return;
      // Logs are only processed up to safeBlock = latest - CONFIRMATIONS, so settlement is final here.
      updateBatch(batch.org_id, batchId, { state: "SETTLED", tx_settled: txHash });
      emitEvent(batch.org_id, "payroll.batch.settled", { chainBatchId: batchId, txHash });
      return;
    }
    if (ev.eventName === "DisclosureGranted") {
      const batchId = Number(a.batchId);
      const batch = getBatchByChainIdAnyOrg(batchId);
      if (!batch) return;
      const grantee = String(a.grantee ?? "").toLowerCase();
      const already = listDisclosures(batch.org_id).some((d) => d.tx_hash === txHash && d.grantee_wallet.toLowerCase() === grantee);
      if (!already) {
        addDisclosure({
          orgId: batch.org_id,
          chainBatchId: batchId,
          granteeWallet: grantee,
          scope: "payroll_batch_total",
          txHash,
        });
      }
      return;
    }
  }

  if (ev.contract === "VeilGrantManager") {
    if (ev.eventName === "ProgramCreated") {
      insertGrantProgram({
        orgId: orgIdOf(a.orgId),
        chainProgramId: String(a.programId ?? ""),
        policyVersion: typeof a.policyVersion === "string" ? a.policyVersion : null,
        txHash,
      });
      return;
    }
    if (ev.eventName === "GrantRequested") {
      upsertGrantAllocation({
        orgId: orgIdOf(a.orgId),
        chainGrantId: Number(a.grantId),
        chainProgramId: String(a.programId ?? ""),
        recipient: String(a.recipient ?? "").toLowerCase(),
        approvalRequestId: Number(a.approvalRequestId ?? 0),
        state: "PENDING_APPROVAL",
        allocationHandle: typeof a.allocationHandle === "string" ? a.allocationHandle : null,
        withinCeilingHandle: typeof a.withinCeilingHandle === "string" ? a.withinCeilingHandle : null,
        txRequested: txHash,
      });
      return;
    }
    if (ev.eventName === "GrantVerdictFinalized") {
      const grantId = Number(a.grantId);
      const alloc = getGrantAllocationAnyOrg(grantId);
      if (!alloc) return;
      updateGrantAllocation(alloc.org_id, grantId, {
        state: a.ok ? "APPROVED" : "REJECTED",
        ceiling_passed: a.ok ? 1 : 0,
        tx_verdict: txHash,
      });
      return;
    }
    if (ev.eventName === "GrantDisbursed") {
      const grantId = Number(a.grantId);
      const alloc = getGrantAllocationAnyOrg(grantId);
      if (!alloc) return;
      updateGrantAllocation(alloc.org_id, grantId, { state: "DISBURSED", tx_disbursed: txHash });
      return;
    }
  }
}

export async function safeSyncIndexer(): Promise<SyncResult | null> {
  try {
    return await syncIndexer();
  } catch (err) {
    log("warn", { msg: "indexer sync failed", error: String((err as Error)?.message ?? err) });
    return null;
  }
}
