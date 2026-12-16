/* Transaction-verification sync services for live mode route handlers.
   Every state change is derived from a verified BSC testnet receipt + event log; client payloads are only cross-checked. */
import { decodeFunctionData, keccak256, stringToBytes, type Abi, type Hash } from "viem";
import { CONTRACT_ABIS } from "@/lib/chain/abis";
import { ApiError } from "./api";
import { deployedAddress, getChainClient, verifyTx } from "./chain";
import {
  addDisclosure,
  getApprovalByChainId,
  getBatchByChainId,
  getGrantAllocation,
  insertBatch,
  insertDecision,
  insertEvidence,
  insertGrantProgram,
  listDecisions,
  listDisclosures,
  listEntries,
  replaceBatchEntries,
  updateApproval,
  updateBatch,
  updateGrantAllocation,
  upsertApproval,
  upsertGrantAllocation,
  type ApprovalRow,
  type BatchRow,
  type DisclosureRow,
  type GrantAllocationRow,
} from "./repo";
import { emitEvent } from "./webhooks";
import type { ContractName } from "@/lib/chain/deployment";

const MODULE_LABELS: Record<string, string> = {};
for (const label of ["payroll", "treasury", "grants"]) {
  MODULE_LABELS[keccak256(stringToBytes(label)).toLowerCase()] = label;
}
export function moduleLabel(hash: unknown): string {
  const key = String(hash ?? "").toLowerCase();
  return MODULE_LABELS[key] ?? key;
}

const BATCH_STATE_NAMES = ["NONE", "CREATED", "POLICY_CHECKED", "POLICY_FAILED", "PENDING_APPROVAL", "SETTLED"] as const;
export function batchStateName(state: unknown): string {
  const n = Number(state);
  return BATCH_STATE_NAMES[n] ?? "CREATED";
}

function hexEq(a: unknown, b: string): boolean {
  return String(a ?? "").toLowerCase() === b.toLowerCase();
}

async function readContract<T>(
  contractName: ContractName,
  functionName: string,
  args: readonly unknown[] = [],
): Promise<T> {
  const client = getChainClient();
  return client.readContract({
    address: deployedAddress(contractName),
    abi: CONTRACT_ABIS[contractName] as unknown as Abi,
    functionName,
    args,
  }) as Promise<T>;
}

export interface BatchEntryInput {
  name?: string;
  team?: string;
  recipient: `0x${string}`;
}

export interface BatchDetail extends BatchRow {
  entries: {
    idx: number;
    contributorName: string | null;
    team: string | null;
    recipient: string;
    amountHandle: string | null;
  }[];
  approval: (ApprovalRow & { decisions: ReturnType<typeof listDecisions> }) | null;
  disclosures: DisclosureRow[];
}

export function getBatchDetail(orgId: string, chainBatchId: number): BatchDetail {
  const batch = getBatchByChainId(orgId, chainBatchId);
  if (!batch) throw new ApiError(404, "not_found", "Payroll batch not found");
  const entries = getBatchEntries(batch.id);
  const approval = batch.approval_request_id ? getApprovalByChainId(orgId, batch.approval_request_id) : undefined;
  return {
    ...batch,
    entries,
    approval: approval ? { ...approval, decisions: listDecisions(approval.id) } : null,
    disclosures: listDisclosures(orgId).filter((d) => d.chain_batch_id === chainBatchId),
  };
}

function getBatchEntries(batchId: number) {
  return listEntries(batchId).map((e) => ({
    idx: e.idx,
    contributorName: e.contributor_name,
    team: e.team,
    recipient: e.recipient,
    amountHandle: e.amount_handle,
  }));
}

/** Verify + persist a real `createBatch` transaction. Checks calldata recipients/period against event + DB inputs. */
export async function recordBatchCreated(params: {
  orgId: string;
  txHash: Hash;
  wallet: `0x${string}`;
  periodLabel: string;
  entries: BatchEntryInput[];
}): Promise<BatchDetail> {
  const { orgId, txHash, wallet, periodLabel, entries } = params;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 24) {
    throw new ApiError(422, "validation_error", "entries must contain 1–24 items");
  }
  const verified = await verifyTx({
    txHash,
    contractName: "VeilPayrollManager",
    eventName: "BatchCreated",
    from: wallet,
    validate: (args) => {
      if (!hexEq(args.orgId, orgId)) throw new ApiError(422, "validation_error", "BatchCreated orgId mismatch");
      if (Number(args.entryCount) !== entries.length) throw new ApiError(422, "validation_error", "BatchCreated entryCount mismatch");
    },
  });
  const batchId = Number(verified.args.batchId);

  // Cross-check transaction calldata: period hash, recipients order, encrypted input count.
  const tx = await getChainClient().getTransaction(txHash);
  const decoded = decodeFunctionData({
    abi: CONTRACT_ABIS.VeilPayrollManager as unknown as Abi,
    data: tx.input,
  });
  if (decoded.functionName !== "createBatch") throw new ApiError(422, "validation_error", "Transaction is not createBatch");
  const args = (decoded.args ?? []) as readonly unknown[];
  const calldataOrgId = String(args[0] ?? "");
  const calldataPeriod = String(args[1] ?? "");
  const calldataRecipients = (args[2] ?? []) as string[];
  const calldataEncrypted = (args[3] ?? []) as unknown[];
  if (!hexEq(calldataOrgId, orgId)) throw new ApiError(422, "validation_error", "createBatch orgId mismatch");
  if (!hexEq(calldataPeriod, keccak256(stringToBytes(periodLabel)))) {
    throw new ApiError(422, "validation_error", "periodLabel does not match the on-chain period hash");
  }
  if (calldataRecipients.length !== entries.length || calldataEncrypted.length !== entries.length) {
    throw new ApiError(422, "validation_error", "createBatch calldata entry count mismatch");
  }
  for (let i = 0; i < entries.length; i++) {
    if (!hexEq(calldataRecipients[i], entries[i].recipient)) {
      throw new ApiError(422, "validation_error", `recipient mismatch at index ${i}`);
    }
  }

  const chainEntries: { idx: number; contributorName: string | null; team: string | null; recipient: string; amountHandle: string | null }[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entryResult = await readContract<readonly [string, string]>("VeilPayrollManager", "getBatchEntry", [BigInt(batchId), BigInt(i)]);
    chainEntries.push({
      idx: i,
      contributorName: entries[i].name ?? null,
      team: entries[i].team ?? null,
      recipient: String(entryResult[0]).toLowerCase(),
      amountHandle: String(entryResult[1]),
    });
  }
  const meta = await readContract<readonly unknown[]>("VeilPayrollManager", "getBatchMeta", [BigInt(batchId)]);

  let batch = getBatchByChainId(orgId, batchId);
  if (!batch) {
    const id = insertBatch({
      orgId,
      chainBatchId: batchId,
      period: periodLabel,
      policyId: String(meta[5]),
      policyVersion: String(meta[6]),
      state: batchStateName(meta[2]),
      creator: String(meta[1]),
      totalHandle: String(meta[7]),
      budgetOkHandle: String(meta[8]),
      capOkHandle: String(meta[9]),
      txCreated: txHash,
    });
    batch = getBatchByChainId(orgId, batchId) ?? ({ id } as unknown as BatchRow);
  } else {
    updateBatch(orgId, batchId, {
      period: periodLabel,
      policy_id: String(meta[5]),
      policy_version: String(meta[6]),
      state: batchStateName(meta[2]),
      total_handle: String(meta[7]),
      budget_ok_handle: String(meta[8]),
      cap_ok_handle: String(meta[9]),
      tx_created: txHash,
    });
  }
  replaceBatchEntries(batch.id, chainEntries);
  insertEvidence({
    orgId,
    module: "payroll",
    action: "payroll.batch.created",
    actor: wallet,
    classification: "PUBLIC",
    payloadHash: String(meta[7]),
    txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Batch #${batchId} · ${entries.length} encrypted entries · policy ${String(meta[6])}`,
  });
  emitEvent(orgId, "payroll.batch.created", { chainBatchId: batchId, txHash });
  return getBatchDetail(orgId, batchId);
}

export async function recordPolicyVerdict(params: { orgId: string; txHash: Hash; wallet: `0x${string}` }): Promise<BatchDetail> {
  const { orgId, txHash, wallet } = params;
  const verified = await verifyTx({
    txHash,
    contractName: "VeilPayrollManager",
    eventName: "PolicyVerdictFinalized",
    from: wallet,
  });
  const batchId = Number(verified.args.batchId);
  const batch = getBatchByChainId(orgId, batchId);
  if (!batch || !hexEq(batch.org_id, orgId)) throw new ApiError(404, "not_found", "Payroll batch not found");
  const passed = Boolean(verified.args.budgetPassed) && Boolean(verified.args.capPassed);
  updateBatch(orgId, batchId, {
    state: passed ? "POLICY_CHECKED" : "POLICY_FAILED",
    budget_passed: verified.args.budgetPassed ? 1 : 0,
    cap_passed: verified.args.capPassed ? 1 : 0,
    tx_verdict: txHash,
  });
  insertEvidence({
    orgId,
    module: "payroll",
    action: "payroll.policy.verdict",
    actor: wallet,
    classification: "PUBLIC",
    txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Batch #${batchId} · budget=${Boolean(verified.args.budgetPassed)} cap=${Boolean(verified.args.capPassed)}`,
  });
  emitEvent(orgId, "payroll.policy.verdict", { chainBatchId: batchId, passed, txHash });
  return getBatchDetail(orgId, batchId);
}

export async function recordApprovalRequest(params: { orgId: string; txHash: Hash; wallet: `0x${string}` }): Promise<BatchDetail> {
  const { orgId, txHash, wallet } = params;
  const verified = await verifyTx({
    txHash,
    contractName: "VeilPayrollManager",
    eventName: "BatchApprovalRequested",
    from: wallet,
  });
  const batchId = Number(verified.args.batchId);
  const requestId = Number(verified.args.requestId);
  const batch = getBatchByChainId(orgId, batchId);
  if (!batch) throw new ApiError(404, "not_found", "Payroll batch not found");
  const reqTuple = await readContract<readonly unknown[]>("VeilApprovalManager", "getRequest", [BigInt(requestId)]);
  const expiresAtTs = Number(reqTuple[7]);
  upsertApproval({
    orgId,
    chainRequestId: requestId,
    module: "payroll",
    opId: `0x${batchId.toString(16).padStart(64, "0")}`,
    chainBatchId: batchId,
    requiredCount: Number(reqTuple[4]),
    approvalCount: Number(reqTuple[5]),
    status: "pending",
    expiresAt: expiresAtTs > 0 ? new Date(expiresAtTs * 1000).toISOString() : null,
    txHash,
  });
  updateBatch(orgId, batchId, { approval_request_id: requestId, state: "PENDING_APPROVAL" });
  insertEvidence({
    orgId,
    module: "payroll",
    action: "payroll.approval.requested",
    actor: wallet,
    classification: "PUBLIC",
    txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Batch #${batchId} · approval request #${requestId} (2-of-2, 72h)`,
  });
  emitEvent(orgId, "approval.requested", { requestId, chainBatchId: batchId, txHash });
  return getBatchDetail(orgId, batchId);
}

const APPROVAL_STATUS = ["none", "pending", "approved", "rejected", "expired"] as const;

async function ensureApprovalRow(orgId: string, requestId: number): Promise<ApprovalRow> {
  const existing = getApprovalByChainId(orgId, requestId);
  if (existing) return existing;
  const reqTuple = await readContract<readonly unknown[]>("VeilApprovalManager", "getRequest", [BigInt(requestId)]);
  const chainOrgId = String(reqTuple[0]);
  if (!hexEq(chainOrgId, orgId)) throw new ApiError(404, "not_found", "Approval request not found for this organization");
  const module = moduleLabel(reqTuple[1]);
  const opId = String(reqTuple[2]);
  const expiresTs = Number(reqTuple[7]);
  return upsertApproval({
    orgId,
    chainRequestId: requestId,
    module,
    opId,
    chainBatchId: module === "payroll" ? Number(BigInt(opId)) : null,
    requiredCount: Number(reqTuple[4]),
    approvalCount: Number(reqTuple[5]),
    status: APPROVAL_STATUS[Number(reqTuple[8])] ?? "pending",
    expiresAt: expiresTs > 0 ? new Date(expiresTs * 1000).toISOString() : null,
  });
}

export async function recordApprovalDecision(params: {
  orgId: string;
  txHash: Hash;
  wallet: `0x${string}`;
}): Promise<ApprovalRow & { decisions: ReturnType<typeof listDecisions> }> {
  const { orgId, txHash, wallet } = params;
  const verified = await verifyTx({
    txHash,
    contractName: "VeilApprovalManager",
    eventName: "DecisionRecorded",
    from: wallet,
    validate: (args) => {
      if (!hexEq(args.approver, wallet)) throw new ApiError(422, "validation_error", "DecisionRecorded approver mismatch");
    },
  });
  const requestId = Number(verified.args.requestId);
  const approval = await ensureApprovalRow(orgId, requestId);
  insertDecision({
    approvalId: approval.id,
    wallet,
    decision: verified.args.approve ? "approved" : "rejected",
    txHash,
  });
  const reqTuple = await readContract<readonly unknown[]>("VeilApprovalManager", "getRequest", [BigInt(requestId)]);
  const status = APPROVAL_STATUS[Number(reqTuple[8])] ?? "pending";
  updateApproval(orgId, requestId, { status, approval_count: Number(reqTuple[5]) });
  insertEvidence({
    orgId,
    module: approval.module,
    action: "approval.decided",
    actor: wallet,
    classification: "PUBLIC",
    txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Request #${requestId} · ${verified.args.approve ? "approved" : "rejected"} · ${Number(reqTuple[5])}/${Number(reqTuple[4])}`,
  });
  emitEvent(orgId, "approval.decided", { requestId, approved: Boolean(verified.args.approve), txHash });
  const updated = getApprovalByChainId(orgId, requestId)!;
  return { ...updated, decisions: listDecisions(updated.id) };
}

export async function recordBatchExecution(params: { orgId: string; txHash: Hash; wallet: `0x${string}` }): Promise<BatchDetail> {
  const { orgId, txHash, wallet } = params;
  const verified = await verifyTx({
    txHash,
    contractName: "VeilPayrollManager",
    eventName: "BatchSettled",
    from: wallet,
  });
  const batchId = Number(verified.args.batchId);
  const batch = getBatchByChainId(orgId, batchId);
  if (!batch) throw new ApiError(404, "not_found", "Payroll batch not found");
  // Receipt success = CONFIRMED; the indexer marks SETTLED only after 3 confirmations.
  updateBatch(orgId, batchId, { state: "CONFIRMED", tx_settled: txHash });
  insertEvidence({
    orgId,
    module: "payroll",
    action: "payroll.batch.confirmed",
    actor: wallet,
    classification: "PUBLIC",
    txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Batch #${batchId} confirmed on BSC testnet (awaiting 3 confirmations for SETTLED)`,
  });
  emitEvent(orgId, "payroll.batch.confirmed", { chainBatchId: batchId, txHash });
  return getBatchDetail(orgId, batchId);
}

export async function recordBatchDisclosure(params: {
  orgId: string;
  txHash: Hash;
  wallet: `0x${string}`;
  granteeWallet: `0x${string}`;
  expiresAt?: string | null;
}): Promise<DisclosureRow> {
  const { orgId, txHash, wallet, granteeWallet, expiresAt } = params;
  const verified = await verifyTx({
    txHash,
    contractName: "VeilPayrollManager",
    eventName: "DisclosureGranted",
    from: wallet,
    validate: (args) => {
      if (!hexEq(args.grantee, granteeWallet)) throw new ApiError(422, "validation_error", "DisclosureGranted grantee mismatch");
    },
  });
  const batchId = Number(verified.args.batchId);
  const batch = getBatchByChainId(orgId, batchId);
  if (!batch) throw new ApiError(404, "not_found", "Payroll batch not found");
  const existing = listDisclosures(orgId).find((d) => d.tx_hash === txHash && d.grantee_wallet.toLowerCase() === granteeWallet.toLowerCase());
  const grant = existing ?? addDisclosure({
    orgId,
    chainBatchId: batchId,
    granteeWallet,
    scope: "payroll_batch_total",
    expiresAt: expiresAt ?? null,
    txHash,
  });
  insertEvidence({
    orgId,
    module: "payroll",
    action: "disclosure.granted",
    actor: wallet,
    classification: "RESTRICTED",
    txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Batch #${batchId} aggregate ACL granted to ${granteeWallet}${expiresAt ? ` until ${expiresAt}` : ""} (prospective only)`,
  });
  emitEvent(orgId, "disclosure.granted", { chainBatchId: batchId, granteeWallet, txHash });
  return grant;
}

export async function recordDisclosureDenied(params: { orgId: string; batchId: number; wallet: `0x${string}` }): Promise<void> {
  const { orgId, batchId, wallet } = params;
  const batch = getBatchByChainId(orgId, batchId);
  if (!batch) throw new ApiError(404, "not_found", "Payroll batch not found");
  const canDecrypt = await readContract<boolean>("VeilPayrollManager", "canUserDecryptTotal", [BigInt(batchId), wallet]);
  if (canDecrypt) throw new ApiError(422, "validation_error", "Wallet has a valid disclosure ACL grant; denial not recorded");
  insertEvidence({
    orgId,
    module: "security",
    action: "payroll.decryption_denied",
    actor: wallet,
    classification: "RESTRICTED",
    detail: `Wallet ${wallet} lacks ACL authorization for batch #${batchId} aggregate — no plaintext disclosed`,
  });
  emitEvent(orgId, "decryption.denied", { chainBatchId: batchId, wallet });
}

/* ---------------- grants ---------------- */

export async function recordGrantProgram(params: { orgId: string; txHash: Hash; wallet: `0x${string}` }): Promise<void> {
  const verified = await verifyTx({
    txHash: params.txHash,
    contractName: "VeilGrantManager",
    eventName: "ProgramCreated",
    from: params.wallet,
    validate: (args) => {
      if (!hexEq(args.orgId, params.orgId)) throw new ApiError(422, "validation_error", "ProgramCreated orgId mismatch");
    },
  });
  insertGrantProgram({
    orgId: params.orgId,
    chainProgramId: String(verified.args.programId),
    policyVersion: String(verified.args.policyVersion),
    txHash: params.txHash,
  });
  insertEvidence({
    orgId: params.orgId,
    module: "grants",
    action: "grant.program.created",
    actor: params.wallet,
    classification: "PUBLIC",
    txHash: params.txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Program ${String(verified.args.programId).slice(0, 18)}… created`,
  });
}

export async function recordGrantRequested(params: { orgId: string; txHash: Hash; wallet: `0x${string}` }): Promise<GrantAllocationRow> {
  const verified = await verifyTx({
    txHash: params.txHash,
    contractName: "VeilGrantManager",
    eventName: "GrantRequested",
    from: params.wallet,
    validate: (args) => {
      if (!hexEq(args.orgId, params.orgId)) throw new ApiError(422, "validation_error", "GrantRequested orgId mismatch");
    },
  });
  const grantId = Number(verified.args.grantId);
  const approvalRequestId = Number(verified.args.approvalRequestId);
  const alloc = upsertGrantAllocation({
    orgId: params.orgId,
    chainGrantId: grantId,
    chainProgramId: String(verified.args.programId),
    recipient: String(verified.args.recipient).toLowerCase(),
    approvalRequestId,
    state: "PENDING_APPROVAL",
    allocationHandle: String(verified.args.allocationHandle),
    withinCeilingHandle: String(verified.args.withinCeilingHandle),
    txRequested: params.txHash,
  });
  const reqTuple = await readContract<readonly unknown[]>("VeilApprovalManager", "getRequest", [BigInt(approvalRequestId)]);
  upsertApproval({
    orgId: params.orgId,
    chainRequestId: approvalRequestId,
    module: "grants",
    opId: String(reqTuple[2]),
    requiredCount: Number(reqTuple[4]),
    status: "pending",
    expiresAt: Number(reqTuple[7]) > 0 ? new Date(Number(reqTuple[7]) * 1000).toISOString() : null,
    txHash: params.txHash,
  });
  insertEvidence({
    orgId: params.orgId,
    module: "grants",
    action: "grant.requested",
    actor: params.wallet,
    classification: "ENCRYPTED",
    payloadHash: String(verified.args.allocationHandle),
    txHash: params.txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Grant #${grantId} requested · approval request #${approvalRequestId}`,
  });
  emitEvent(params.orgId, "grant.requested", { grantId, approvalRequestId, txHash: params.txHash });
  return alloc;
}

export async function recordGrantVerdict(params: { orgId: string; grantId: number; txHash: Hash; wallet: `0x${string}` }): Promise<GrantAllocationRow> {
  const verified = await verifyTx({
    txHash: params.txHash,
    contractName: "VeilGrantManager",
    eventName: "GrantVerdictFinalized",
    from: params.wallet,
    validate: (args) => {
      if (Number(args.grantId) !== params.grantId) throw new ApiError(422, "validation_error", "GrantVerdictFinalized grantId mismatch");
    },
  });
  const alloc = getGrantAllocation(params.orgId, params.grantId);
  if (!alloc) throw new ApiError(404, "not_found", "Grant allocation not found");
  const ok = Boolean(verified.args.ok);
  updateGrantAllocation(params.orgId, params.grantId, {
    state: ok ? "APPROVED" : "REJECTED",
    ceiling_passed: ok ? 1 : 0,
    tx_verdict: params.txHash,
  });
  insertEvidence({
    orgId: params.orgId,
    module: "grants",
    action: "grant.ceiling.verdict",
    actor: params.wallet,
    classification: "PUBLIC",
    txHash: params.txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Grant #${params.grantId} ceiling verdict: ${ok ? "within ceiling" : "exceeds ceiling"}`,
  });
  return getGrantAllocation(params.orgId, params.grantId)!;
}

export async function recordGrantDisbursed(params: { orgId: string; grantId: number; txHash: Hash; wallet: `0x${string}` }): Promise<GrantAllocationRow> {
  const verified = await verifyTx({
    txHash: params.txHash,
    contractName: "VeilGrantManager",
    eventName: "GrantDisbursed",
    from: params.wallet,
    validate: (args) => {
      if (Number(args.grantId) !== params.grantId) throw new ApiError(422, "validation_error", "GrantDisbursed grantId mismatch");
    },
  });
  const alloc = getGrantAllocation(params.orgId, params.grantId);
  if (!alloc) throw new ApiError(404, "not_found", "Grant allocation not found");
  updateGrantAllocation(params.orgId, params.grantId, { state: "DISBURSED", tx_disbursed: params.txHash });
  insertEvidence({
    orgId: params.orgId,
    module: "grants",
    action: "grant.disbursed",
    actor: params.wallet,
    classification: "PUBLIC",
    payloadHash: String(verified.args.allocationHandle ?? alloc.allocation_handle),
    txHash: params.txHash,
    chainBlock: verified.blockNumber,
    logIndex: verified.logIndex,
    detail: `Grant #${params.grantId} disbursed to ${alloc.recipient}`,
  });
  emitEvent(params.orgId, "grant.disbursed", { grantId: params.grantId, txHash: params.txHash });
  return getGrantAllocation(params.orgId, params.grantId)!;
}

export async function readTreasuryState(orgId: string) {
  const [recordHandle, budgetHandle, headroomHandle, hasBudget, policyId, policyVersion] = await Promise.all([
    readContract<string>("VeilConfidentialTreasury", "recordHandleOf", [orgId]),
    readContract<string>("VeilConfidentialTreasury", "budgetHandleOf", [orgId]),
    readContract<string>("VeilConfidentialTreasury", "lastHeadroomHandleOf", [orgId]),
    readContract<boolean>("VeilConfidentialTreasury", "hasBudget", [orgId]),
    readContract<string>("VeilConfidentialTreasury", "budgetPolicyId", [orgId]),
    readContract<string>("VeilConfidentialTreasury", "budgetVersion", [orgId]),
  ]);
  return {
    token: { address: deployedAddress("VeilConfidentialToken"), symbol: "vcUSD", decimals: 2 },
    treasury: deployedAddress("VeilConfidentialTreasury"),
    payroll: deployedAddress("VeilPayrollManager"),
    approvalManager: deployedAddress("VeilApprovalManager"),
    organizationRegistry: deployedAddress("VeilOrganizationRegistry"),
    policyEngine: deployedAddress("VeilPolicyEngine"),
    recordHandle,
    budgetHandle,
    headroomHandle,
    hasBudget,
    budgetPolicyId: policyId,
    budgetVersion: policyVersion,
    lastHeadroomOk: await readContract<boolean>("VeilConfidentialTreasury", "lastHeadroomOk", [orgId]).catch(() => false),
  };
}
