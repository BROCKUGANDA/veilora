import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  encodeAbiParameters,
  encodeEventTopics,
  keccak256,
  stringToBytes,
  toHex,
  type Abi,
  type AbiEvent,
  type Address,
  type Hash,
  type Hex,
  type Log,
} from "viem";
import { CONTRACT_ABIS, type ContractAbiName } from "@/lib/chain/abis";
import { DEPLOYMENT } from "@/lib/chain/deployment";
import { resetDbForTests } from "@/lib/server/db";
import { setChainClientForTests, type ChainClient } from "@/lib/server/chain";
import { syncIndexer } from "@/lib/server/indexer";
import { getApprovalByChainId, listDecisions, getBatchByChainId, setState, getState } from "@/lib/server/repo";

const ORG = "0x1111111111111111111111111111111111111111111111111111111111111111";
const ADDRS: Record<string, Address> = {
  VeilPayrollManager: "0x0000000000000000000000000000000000000a01",
  VeilApprovalManager: "0x0000000000000000000000000000000000000a02",
  VeilOrganizationRegistry: "0x0000000000000000000000000000000000000a03",
};
const ORIGINAL_DEPLOYMENT = { status: DEPLOYMENT.status, blockNumber: DEPLOYMENT.blockNumber, contracts: { ...DEPLOYMENT.contracts } };

function makeLog(
  contractName: ContractAbiName,
  address: Address,
  eventName: string,
  args: Record<string, unknown>,
  blockNumber: number,
  logIndex: number,
  txHash: Hash,
): Log {
  const abi = CONTRACT_ABIS[contractName] as unknown as Abi;
  const item = (abi as readonly { type: string; name?: string }[]).find((e) => e.type === "event" && e.name === eventName) as AbiEvent | undefined;
  if (!item) throw new Error(`Event not found: ${contractName}.${eventName}`);
  const topics = encodeEventTopics({ abi: [item], eventName, args } as unknown as Parameters<typeof encodeEventTopics>[0]) as readonly Hex[];
  const nonIndexed = item.inputs.filter((i) => !i.indexed);
  const data: Hex = nonIndexed.length
    ? encodeAbiParameters(
        nonIndexed.map((i) => ({ name: i.name ?? "", type: i.type })),
        nonIndexed.map((i) => args[i.name ?? ""] ?? 0n),
      )
    : "0x";
  return {
    address,
    topics: [...topics],
    data,
    blockNumber: BigInt(blockNumber),
    transactionHash: txHash,
    transactionIndex: 0,
    blockHash: keccak256(toHex(`block-${blockNumber}`)),
    logIndex,
    removed: false,
  } as unknown as Log;
}

function fakeClient(latest: { value: bigint }, logs: { address: Address; log: Log }[], calls: { fromBlock: bigint; toBlock: bigint }[]) {
  const client: ChainClient = {
    getChainId: async () => 97,
    getBlockNumber: async () => latest.value,
    getBlock: async (n?: bigint) => {
      if (n === undefined) return { number: latest.value, hash: keccak256(toHex(`block-${latest.value}`)) };
      return { number: n, hash: keccak256(toHex(`block-${n}`)) };
    },
    getTransactionReceipt: async () => {
      throw new Error("unused");
    },
    getTransaction: async () => {
      throw new Error("unused");
    },
    getLogs: async ({ address, fromBlock, toBlock }) => {
      calls.push({ fromBlock, toBlock });
      return logs
        .filter((l) => l.address.toLowerCase() === address.toLowerCase() && l.log.blockNumber! >= fromBlock && l.log.blockNumber! <= toBlock)
        .map((l) => l.log);
    },
    readContract: async () => {
      throw new Error("unused");
    },
  };
  return client;
}

describe("reorg-aware indexer", () => {
  beforeEach(() => {
    resetDbForTests(":memory:");
    DEPLOYMENT.status = "deployed";
    DEPLOYMENT.blockNumber = "1";
    DEPLOYMENT.contracts = { ...ADDRS } as typeof DEPLOYMENT.contracts;
  });
  afterEach(() => {
    setChainClientForTests(null);
    DEPLOYMENT.status = ORIGINAL_DEPLOYMENT.status as typeof DEPLOYMENT.status;
    DEPLOYMENT.blockNumber = ORIGINAL_DEPLOYMENT.blockNumber;
    DEPLOYMENT.contracts = { ...ORIGINAL_DEPLOYMENT.contracts };
  });

  it("reconciles batches/approvals and never settles before 3 confirmations", async () => {
    const payroll = ADDRS.VeilPayrollManager;
    const approvals = ADDRS.VeilApprovalManager;
    const moduleHash = keccak256(stringToBytes("payroll"));
    const policyVersion = keccak256(stringToBytes("comp-v3.2"));
    const opId = `0x${"0".repeat(63)}1`;

    const logs = [
      { address: payroll, log: makeLog("VeilPayrollManager", payroll, "BatchCreated", { batchId: 1n, orgId: ORG, creator: "0x0000000000000000000000000000000000000b01", period: keccak256(toHex("December 2026")), policyId: keccak256(toHex("comp")), policyVersion, entryCount: 2n, totalHandle: keccak256(toHex("total")) }, 10, 0, keccak256(toHex("tx-created"))) },
      { address: payroll, log: makeLog("VeilPayrollManager", payroll, "PolicyVerdictFinalized", { batchId: 1n, budgetPassed: true, capPassed: true, policyVersion }, 11, 0, keccak256(toHex("tx-verdict"))) },
      { address: payroll, log: makeLog("VeilPayrollManager", payroll, "BatchApprovalRequested", { batchId: 1n, requestId: 7n }, 12, 0, keccak256(toHex("tx-req"))) },
      { address: approvals, log: makeLog("VeilApprovalManager", approvals, "RequestCreated", { requestId: 7n, orgId: ORG, module: moduleHash, opId, payloadHash: keccak256(toHex("payload")), requiredCount: 2n, expiresAt: 1893456000n }, 12, 1, keccak256(toHex("tx-req"))) },
      { address: approvals, log: makeLog("VeilApprovalManager", approvals, "DecisionRecorded", { requestId: 7n, approver: "0x0000000000000000000000000000000000000c01", approve: true }, 13, 0, keccak256(toHex("tx-dec1"))) },
      { address: approvals, log: makeLog("VeilApprovalManager", approvals, "DecisionRecorded", { requestId: 7n, approver: "0x0000000000000000000000000000000000000c02", approve: true }, 14, 0, keccak256(toHex("tx-dec2"))) },
      { address: approvals, log: makeLog("VeilApprovalManager", approvals, "RequestFinalized", { requestId: 7n, approved: true }, 14, 1, keccak256(toHex("tx-dec2"))) },
      { address: payroll, log: makeLog("VeilPayrollManager", payroll, "BatchSettled", { batchId: 1n, totalHandle: keccak256(toHex("total")), entryCount: 2n }, 15, 0, keccak256(toHex("tx-settled"))) },
    ];

    // Latest = 16 -> safeBlock = 13: settlement at block 15 must NOT be processed yet.
    const latest = { value: 16n };
    const calls: { fromBlock: bigint; toBlock: bigint }[] = [];
    setChainClientForTests(fakeClient(latest, logs, calls));
    const first = await syncIndexer();
    expect(first.toBlock).toBe("13");
    expect(getBatchByChainId(ORG, 1)?.state).toBe("PENDING_APPROVAL");
    expect(getApprovalByChainId(ORG, 7)?.approval_count).toBe(1);
    expect(listDecisions(getApprovalByChainId(ORG, 7)!.id)).toHaveLength(1);

    // Latest = 20 -> safeBlock = 17: decisions + settlement now processed.
    latest.value = 20n;
    const second = await syncIndexer();
    expect(second.toBlock).toBe("17");
    expect(getBatchByChainId(ORG, 1)?.state).toBe("SETTLED");
    const approval = getApprovalByChainId(ORG, 7)!;
    expect(approval.status).toBe("approved");
    expect(approval.approval_count).toBe(2);
    expect(listDecisions(approval.id)).toHaveLength(2);
    expect(getState("last_block")).toBe("17");
  });

  it("rewinds the cursor when the canonical hash at last_block changes", async () => {
    setState("last_block", "10");
    setState("last_block_hash", "0xdeadbeef");
    const latest = { value: 20n };
    const calls: { fromBlock: bigint; toBlock: bigint }[] = [];
    setChainClientForTests(fakeClient(latest, [], calls));
    await syncIndexer();
    expect(calls.length).toBeGreaterThan(0);
    // Rewound to deploy block (1) and re-fetched through safeBlock 17.
    expect(calls.every((c) => c.fromBlock <= 1n)).toBe(true);
    expect(calls.every((c) => c.toBlock === 17n)).toBe(true);
    expect(getState("last_block")).toBe("17");
    expect(getState("last_block_hash")).toBe(keccak256(toHex("block-17")));
  });
});
