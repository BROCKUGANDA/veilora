/* Server-side chain client + transaction/log verification for BSC testnet sync endpoints. */
import {
  createPublicClient,
  http,
  parseEventLogs,
  type Abi,
  type Address,
  type Hash,
  type Log,
  type TransactionReceipt,
} from "viem";
import { bscTestnet } from "viem/chains";
import { CONTRACT_ABIS } from "@/lib/chain/abis";
import { DEPLOYMENT, SERVER_RPC_URL, type ContractName } from "@/lib/chain/deployment";
import { ApiError } from "./api";

export interface ChainBlock {
  number: bigint;
  hash: `0x${string}` | null;
}

export interface ChainClient {
  getChainId(): Promise<number>;
  getBlockNumber(): Promise<bigint>;
  getBlock(blockNumber?: bigint): Promise<ChainBlock>;
  getTransactionReceipt(hash: Hash): Promise<TransactionReceipt>;
  getTransaction(hash: Hash): Promise<{ input: Hash; from: Address; to: Address | null }>;
  getLogs(params: { address: Address; fromBlock: bigint; toBlock: bigint }): Promise<Log[]>;
  readContract(args: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] }): Promise<unknown>;
}

let realClient: ChainClient | null = null;
let testClient: ChainClient | null = null;

export function setChainClientForTests(client: ChainClient | null): void {
  testClient = client;
}

function createViemChainClient(): ChainClient {
  const client = createPublicClient({
    chain: bscTestnet,
    transport: http(SERVER_RPC_URL, { timeout: 15_000, retryCount: 2 }),
  });
  return {
    getChainId: () => client.getChainId(),
    getBlockNumber: () => client.getBlockNumber(),
    getBlock: async (blockNumber) => {
      const block = await client.getBlock(blockNumber === undefined ? {} : { blockNumber });
      return { number: block.number, hash: block.hash };
    },
    getTransactionReceipt: (hash) => client.getTransactionReceipt({ hash }),
    getTransaction: async (hash) => {
      const tx = await client.getTransaction({ hash });
      return { input: tx.input, from: tx.from, to: tx.to };
    },
    getLogs: ({ address, fromBlock, toBlock }) => client.getLogs({ address, fromBlock, toBlock }),
    readContract: (args) =>
      client.readContract({
        address: args.address,
        abi: args.abi,
        functionName: args.functionName,
        args: args.args ?? [],
      } as unknown as Parameters<typeof client.readContract>[0]) as Promise<unknown>,
  };
}

export function getChainClient(): ChainClient {
  if (testClient) return testClient;
  if (!realClient) realClient = createViemChainClient();
  return realClient;
}

export function deployedAddress(name: ContractName): Address {
  const addr = DEPLOYMENT.contracts[name];
  if (DEPLOYMENT.status !== "deployed" || !addr) {
    throw new ApiError(503, "rpc_degraded", `Contract ${name} is not deployed in the current manifest`);
  }
  return addr;
}

export interface VerifiedTxEvent {
  args: Record<string, unknown>;
  blockNumber: number;
  logIndex: number;
  txHash: Hash;
  from: Address;
}

export interface VerifyTxParams {
  txHash: Hash;
  contractName: ContractName;
  eventName: string;
  /** When provided, the transaction must have been signed by this wallet. */
  from?: Address | null;
  validate?: (args: Record<string, unknown>) => void;
}

/** Verifies a transaction receipt/log on BSC testnet before any database write. Never trusts client payloads. */
export async function verifyTx(params: VerifyTxParams): Promise<VerifiedTxEvent> {
  const client = getChainClient();
  let receipt: TransactionReceipt;
  try {
    receipt = await client.getTransactionReceipt(params.txHash);
  } catch {
    throw new ApiError(503, "rpc_degraded", "RPC unavailable while verifying transaction");
  }
  if (receipt.status !== "success") throw new ApiError(422, "validation_error", "Transaction did not succeed on-chain");
  const expected = deployedAddress(params.contractName);
  if (!receipt.to || receipt.to.toLowerCase() !== expected.toLowerCase()) {
    throw new ApiError(422, "validation_error", `Transaction target does not match ${params.contractName}`);
  }
  if (params.from && receipt.from.toLowerCase() !== params.from.toLowerCase()) {
    throw new ApiError(403, "forbidden", "Transaction signer does not match authenticated wallet");
  }
  const abi = CONTRACT_ABIS[params.contractName] as unknown as Abi;
  interface ParsedEventLike {
    args?: unknown;
    logIndex?: number | null;
  }
  const parsed = parseEventLogs({
    abi,
    logs: receipt.logs,
    eventName: params.eventName as never,
  }) as unknown as ParsedEventLike[];
  const event = parsed[0];
  if (!event) {
    throw new ApiError(422, "validation_error", `Expected ${params.eventName} event from ${params.contractName}`);
  }
  const argsObject = event.args;
  const args: Record<string, unknown> =
    argsObject && typeof argsObject === "object" ? (argsObject as Record<string, unknown>) : {};
  params.validate?.(args);
  return {
    args,
    blockNumber: Number(receipt.blockNumber),
    logIndex: event.logIndex ?? 0,
    txHash: params.txHash,
    from: receipt.from,
  };
}
