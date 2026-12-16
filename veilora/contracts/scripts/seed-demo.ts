/* VEILORA live demo seeder — runs real Zama Protocol FHEVM v0.14 flows on BNB Smart Chain testnet.
   Usage: npm run seed:bsc  (requires contracts/.env + deployed deployments/bscTestnet.json)

   Flows:
   1. Register demo organization + policy versions + approver role
   2. Mint vcUSD to owner, fund treasury, set encrypted treasury budget
   3. Set encrypted payroll policy ($80,000 budget / $6,000 cap), create 24-entry encrypted batch
   4. Public-decrypt policy verdict booleans via @zama-fhe/sdk + finalize with on-chain FHE.checkSignatures
   5. 2-of-2 approvals (owner + approver key) and settlement against treasury
   6. Grant aggregate disclosure ACL to auditor
   7. Grant program: encrypted ceiling, request, ceiling verdict, 2-of-2 approval, disbursement
   8. Write deployments/bscTestnet.evidence.json (hashes/handles/flags only — no amounts)
*/

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  keccak256,
  toHex,
  type Abi,
  type Account,
  type Address,
  type Hash,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet as zamaBscChain } from "@zama-fhe/sdk/chains";
import { CONTRACTS_DIR, EVIDENCE_PATH, loadEnv, readDeployment, requireEnv } from "./utils.ts";

const ABIS = JSON.parse(readFileSync(join(CONTRACTS_DIR, "deployments", "abis.json"), "utf8")) as Record<string, Abi>;

// Synthetic 24-contributor scenario in USD cents ($2,300–$3,900 per contributor, total $80,150 <= $80,000? keep under budget)
const CONTRIBUTOR_SEED: [string, string, number][] = [
  ["Amara Okafor", "Engineering", 3200], ["Dmitri Volkov", "Engineering", 2800],
  ["Yuki Tanaka", "Design", 3600], ["Leila Haddad", "Engineering", 2500],
  ["Samuel Osei", "Research", 3400], ["Ingrid Larsen", "Operations", 2900],
  ["Rohan Mehta", "Engineering", 3800], ["Camille Dubois", "Community", 2400],
  ["Diego Fernández", "Engineering", 3300], ["Mei-Ling Wu", "Research", 2700],
  ["Kwame Mensah", "Engineering", 3100], ["Anastasia Petrova", "Design", 3900],
  ["Tomás Silva", "Operations", 2300], ["Freya Johansson", "Engineering", 3500],
  ["Omar Farouk", "Security", 2800], ["Isabella Ricci", "Engineering", 3700],
  ["Chen Wei", "Community", 2600], ["Nadia Rahman", "Research", 3400],
  ["Lucas Moreau", "Design", 2900], ["Zainab Al-Rashid", "Engineering", 3200],
  ["Ethan Brooks", "Operations", 3000], ["Katarzyna Nowak", "Engineering", 3600],
  ["Josip Kovač", "Infrastructure", 2500], ["Aisha Bello", "Security", 3300],
];

const BUDGET_CENTS = 8_000_000; // $80,000.00
const CAP_CENTS = 600_000; // $6,000.00
const GRANT_CEILING_CENTS = 25_000_000; // $250,000.00
const GRANT_ALLOCATION_CENTS = 1_850_000; // $18,500.00

function recipientAddress(i: number): Address {
  return getAddress(`0x${keccak256(toHex(`veilora-demo-recipient-${i}`)).slice(-40)}`) as Address;
}

interface Clients {
  account: Account;
  publicClient: ReturnType<typeof createPublicClient>;
  walletClient: ReturnType<typeof createWalletClient>;
  sdk: ZamaSDK;
}

function makeClients(rpc: string, account: Account): Clients {
  const publicClient = createPublicClient({ chain: bscTestnet, transport: http(rpc, { timeout: 60_000 }) });
  const walletClient = createWalletClient({ chain: bscTestnet, transport: http(rpc, { timeout: 60_000 }), account });
  const chain = { ...zamaBscChain, network: rpc };
  const config = createConfig({
    chains: [chain],
    publicClient,
    walletClient,
    relayers: { [chain.id]: node({ timeout: 5 * 60_000 }) },
  });
  const sdk = new ZamaSDK(config);
  return { account, publicClient, walletClient, sdk };
}

async function send(
  c: Clients,
  address: Address,
  abi: Abi,
  functionName: string,
  args: readonly unknown[],
): Promise<{ txHash: Hash; blockNumber: string }> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const params = {
        account: c.account,
        address,
        abi,
        functionName,
        args,
        chain: bscTestnet,
      } as unknown as Parameters<typeof c.walletClient.writeContract>[0];
      const txHash = await c.walletClient.writeContract(params);
      const receipt = await c.publicClient.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== "success") throw new Error(`Transaction ${txHash} reverted`);
      return { txHash, blockNumber: receipt.blockNumber.toString() };
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      const retryable = /HCUBlockLimitExceeded|HCUTransactionLimitExceeded|block limit|timeout|rate limit/i.test(msg);
      if (!retryable || attempt === 3) throw err;
      console.warn(`  retrying after block/HCU limit (attempt ${attempt}): ${msg.slice(0, 160)}`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
  throw new Error("unreachable");
}

async function read<T>(
  c: Clients,
  address: Address,
  abi: Abi,
  functionName: string,
  args: readonly unknown[] = [],
): Promise<T> {
  return c.publicClient.readContract({
    address,
    abi,
    functionName,
    args,
  } as unknown as Parameters<typeof c.publicClient.readContract>[0]) as Promise<T>;
}

async function encryptFor(
  c: Clients,
  contractAddress: Address,
  values: bigint[],
): Promise<{ handles: Address[]; inputProof: Hash }> {
  const res = await c.sdk.encrypt({
    values: values.map((v) => ({ type: "euint64" as const, value: v })),
    contractAddress,
    userAddress: c.account.address,
  });
  return { handles: [...(res.encryptedValues as unknown as Address[])], inputProof: res.inputProof as Hash };
}

async function main() {
  loadEnv();
  const rpc = requireEnv("BSC_TESTNET_RPC_URL");
  const ownerPk = requireEnv("BSC_TESTNET_PRIVATE_KEY") as Hash;
  const approverPk = requireEnv("BSC_TESTNET_APPROVER_PRIVATE_KEY") as Hash;

  const deployment = readDeployment();
  if (deployment.status !== "deployed") {
    console.error("Deployment manifest status is not 'deployed'. Run deploy + write-deployment first.");
    process.exit(1);
  }
  const A = deployment.contracts as Record<string, Address>;
  const owner = makeClients(rpc, privateKeyToAccount(ownerPk));
  const approver = makeClients(rpc, privateKeyToAccount(approverPk));
  const auditor = process.env.BSC_TESTNET_AUDITOR_ADDRESS
    ? getAddress(process.env.BSC_TESTNET_AUDITOR_ADDRESS)
    : approver.account.address;

  const chainId = await owner.publicClient.getChainId();
  if (chainId !== 97) throw new Error(`Wrong chain: expected 97, got ${chainId}`);

  const txHashes: Record<string, Hash> = {};
  const orgId = keccak256(toHex("veilora-demo-org"));
  const compPolicyId = keccak256(toHex("comp"));
  const compVersion = keccak256(toHex("comp-v3.2"));
  const grantPolicyId = keccak256(toHex("grant"));
  const grantVersion = keccak256(toHex("grant-v1.4"));
  const period = keccak256(toHex("December 2026"));
  const programId = keccak256(toHex("public-goods"));

  console.log("1/8 Registering demo organization, policies and approver");
  const org = await read<[Address, string, Hash, boolean, boolean]>(
    owner, A.VeilOrganizationRegistry, ABIS.VeilOrganizationRegistry, "getOrg", [orgId],
  );
  if (!org[4]) {
    txHashes.orgRegister = (await send(owner, A.VeilOrganizationRegistry, ABIS.VeilOrganizationRegistry, "registerOrganization", [orgId, "Veilora Demo Org", keccak256(toHex("dao"))])).txHash;
  }
  for (const [pid, ver] of [[compPolicyId, compVersion], [grantPolicyId, grantVersion]] as const) {
    const pv = await read<[boolean, boolean, Hash, bigint]>(
      owner, A.VeilPolicyEngine, ABIS.VeilPolicyEngine, "getPolicyVersion", [orgId, pid, ver],
    );
    if (!pv[0]) {
      txHashes[`policy_${ver.slice(0, 10)}`] = (await send(owner, A.VeilPolicyEngine, ABIS.VeilPolicyEngine, "registerPolicyVersion", [orgId, pid, ver, keccak256(toHex(`rules-${ver}`))])).txHash;
    }
  }
  const approverHasRole = await read<boolean>(
    owner, A.VeilOrganizationRegistry, ABIS.VeilOrganizationRegistry, "hasRole", [orgId, keccak256(toHex("VEIL_APPROVER")), approver.account.address],
  );
  if (!approverHasRole) {
    txHashes.grantApproverRole = (await send(owner, A.VeilOrganizationRegistry, ABIS.VeilOrganizationRegistry, "grantRole", [orgId, keccak256(toHex("VEIL_APPROVER")), approver.account.address])).txHash;
  }

  console.log("2/8 Minting vcUSD, funding treasury and setting budgets");
  const mint = await encryptFor(owner, A.VeilConfidentialToken, [100_000_000n]);
  txHashes.tokenMint = (await send(owner, A.VeilConfidentialToken, ABIS.VeilConfidentialToken, "mint", [owner.account.address, mint.handles[0], mint.inputProof])).txHash;
  const fund = await encryptFor(owner, A.VeilConfidentialTreasury, [100_000_000n]);
  txHashes.treasuryFund = (await send(owner, A.VeilConfidentialTreasury, ABIS.VeilConfidentialTreasury, "fund", [orgId, fund.handles[0], fund.inputProof])).txHash;
  const treasuryBudget = await encryptFor(owner, A.VeilConfidentialTreasury, [BigInt(BUDGET_CENTS)]);
  txHashes.treasuryBudget = (await send(owner, A.VeilConfidentialTreasury, ABIS.VeilConfidentialTreasury, "setBudget", [orgId, compPolicyId, compVersion, treasuryBudget.handles[0], treasuryBudget.inputProof])).txHash;

  console.log("3/8 Setting encrypted payroll policy and creating 24-contributor encrypted batch");
  const policy = await encryptFor(owner, A.VeilPayrollManager, [BigInt(BUDGET_CENTS), BigInt(CAP_CENTS)]);
  txHashes.payrollSetPolicy = (await send(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "setPolicy", [orgId, compPolicyId, compVersion, policy.handles[0], policy.handles[1], policy.inputProof])).txHash;

  const recipients = CONTRIBUTOR_SEED.map((_, i) => recipientAddress(i));
  const amountsCents = CONTRIBUTOR_SEED.map(([, , usd]) => BigInt(usd * 100));
  const batchEnc = await encryptFor(owner, A.VeilPayrollManager, amountsCents);
  const batchBefore = await read<bigint>(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "batchCount");
  const created = await send(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "createBatch", [orgId, period, recipients, batchEnc.handles, batchEnc.inputProof]);
  txHashes.batchCreated = created.txHash;
  const batchId = batchBefore + 1n;

  console.log("4/8 Public-decrypting policy verdicts and finalizing with on-chain signature verification");
  let meta = await read<readonly unknown[]>(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "getBatchMeta", [batchId]);
  const budgetOkHandle = meta[8] as Hash;
  const capOkHandle = meta[9] as Hash;
  const budgetPublic = await owner.sdk.decryption.decryptPublicValues([budgetOkHandle]);
  const capPublic = await owner.sdk.decryption.decryptPublicValues([capOkHandle]);
  txHashes.policyVerdict = (await send(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "finalizePolicyVerdict", [
    batchId, budgetPublic.abiEncodedClearValues, budgetPublic.decryptionProof, capPublic.abiEncodedClearValues, capPublic.decryptionProof,
  ])).txHash;
  meta = await read<readonly unknown[]>(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "getBatchMeta", [batchId]);
  const budgetPassed = Boolean(meta[10]);
  const capPassed = Boolean(meta[11]);
  if (!budgetPassed || !capPassed) throw new Error(`Policy verdict failed: budget=${budgetPassed} cap=${capPassed}`);

  console.log("5/8 Collecting 2-of-2 approvals and settling");
  txHashes.approvalRequest = (await send(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "requestBatchApproval", [batchId])).txHash;
  const approvalRequestId = await read<bigint>(owner, A.VeilApprovalManager, ABIS.VeilApprovalManager, "requestCount");
  txHashes.decisionOwner = (await send(owner, A.VeilApprovalManager, ABIS.VeilApprovalManager, "decide", [approvalRequestId, true])).txHash;
  txHashes.decisionApprover = (await send(approver, A.VeilApprovalManager, ABIS.VeilApprovalManager, "decide", [approvalRequestId, true])).txHash;
  const approved = await read<boolean>(owner, A.VeilApprovalManager, ABIS.VeilApprovalManager, "isApproved", [approvalRequestId]);
  if (!approved) throw new Error("Approval not finalized");
  // Zama's 5M per-tx HCU depth limit caps a single settleBatch call to SETTLE_CHUNK_SIZE entries;
  // each transaction resets the transient depth meter, so 24 entries settle in three verified chunks.
  let settleChunks = 0;
  let settledMeta = await read<readonly unknown[]>(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "getBatchMeta", [batchId]);
  while (Number(settledMeta[15]) < Number(settledMeta[3])) {
    const chunk = await send(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "settleBatch", [batchId]);
    settleChunks += 1;
    txHashes[`settledChunk${settleChunks}`] = chunk.txHash;
    txHashes.settled = chunk.txHash;
    settledMeta = await read<readonly unknown[]>(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "getBatchMeta", [batchId]);
    if (Number(settledMeta[15]) < Number(settledMeta[3]) && settleChunks >= 10) {
      throw new Error(`Settlement stalled at ${String(settledMeta[15])}/${String(settledMeta[3])} entries`);
    }
  }
  if (Number(settledMeta[2]) !== 5) throw new Error(`Batch not Settled: state ${String(settledMeta[2])}`);

  console.log("6/8 Granting authorized aggregate disclosure to auditor");
  txHashes.disclosure = (await send(owner, A.VeilPayrollManager, ABIS.VeilPayrollManager, "grantDisclosure", [batchId, auditor])).txHash;

  console.log("7/8 Running confidential grant allocation scenario");
  const ceiling = await encryptFor(owner, A.VeilGrantManager, [BigInt(GRANT_CEILING_CENTS)]);
  txHashes.grantProgram = (await send(owner, A.VeilGrantManager, ABIS.VeilGrantManager, "createProgram", [orgId, programId, grantPolicyId, grantVersion, ceiling.handles[0], ceiling.inputProof])).txHash;
  const grantRecipient = recipientAddress(100);
  const allocation = await encryptFor(owner, A.VeilGrantManager, [BigInt(GRANT_ALLOCATION_CENTS)]);
  const grantBefore = await read<bigint>(owner, A.VeilGrantManager, ABIS.VeilGrantManager, "grantCount");
  txHashes.grantRequest = (await send(owner, A.VeilGrantManager, ABIS.VeilGrantManager, "requestGrant", [orgId, programId, grantRecipient, allocation.handles[0], allocation.inputProof])).txHash;
  const grantId = grantBefore + 1n;
  const grantMeta = await read<readonly unknown[]>(owner, A.VeilGrantManager, ABIS.VeilGrantManager, "getGrant", [grantId]);
  const grantWithinHandle = grantMeta[6] as Hash;
  const grantPublic = await owner.sdk.decryption.decryptPublicValues([grantWithinHandle]);
  txHashes.grantVerdict = (await send(owner, A.VeilGrantManager, ABIS.VeilGrantManager, "finalizeCeilingVerdict", [grantId, grantPublic.abiEncodedClearValues, grantPublic.decryptionProof])).txHash;
  const grantReqId = grantMeta[3] as bigint;
  txHashes.grantDecisionOwner = (await send(owner, A.VeilApprovalManager, ABIS.VeilApprovalManager, "decide", [grantReqId, true])).txHash;
  txHashes.grantDecisionApprover = (await send(approver, A.VeilApprovalManager, ABIS.VeilApprovalManager, "decide", [grantReqId, true])).txHash;
  txHashes.grantDisbursed = (await send(owner, A.VeilGrantManager, ABIS.VeilGrantManager, "disburseGrant", [grantId])).txHash;

  console.log("8/8 Writing evidence manifest");
  const evidence = {
    network: "bscTestnet",
    chainId: 97,
    generatedAt: new Date().toISOString(),
    explorerBase: "https://testnet.bscscan.com/tx/",
    orgId,
    deployer: owner.account.address,
    approver: approver.account.address,
    auditor,
    policyVersions: {
      payroll: { policyId: compPolicyId, version: compVersion, config: { budgetUsd: 80000, perContributorCapUsd: 6000 } },
      grant: { policyId: grantPolicyId, version: grantVersion, config: { programCeilingUsd: 250000 } },
    },
    payroll: {
      batchId: batchId.toString(),
      periodLabel: "December 2026",
      entryCount: CONTRIBUTOR_SEED.length,
      settleChunks,
      entries: CONTRIBUTOR_SEED.map(([name, team], i) => ({ name, team, recipient: recipients[i] })),
      approvalRequestId: approvalRequestId.toString(),
      verdict: { budgetPassed, capPassed },
      batchCreatedBlock: created.blockNumber,
      txHashes,
    },
    grant: {
      programId,
      grantId: grantId.toString(),
      approvalRequestId: grantReqId.toString(),
      recipient: grantRecipient,
    },
  };
  writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2) + "\n");
  console.log(`Evidence written → ${EVIDENCE_PATH}`);
  for (const [k, v] of Object.entries(txHashes)) {
    console.log(`  ${k.padEnd(24)} https://testnet.bscscan.com/tx/${v}`);
  }
  console.log(`Payroll batch #${batchId} settled · grant #${grantId} disbursed · verdict budget=${budgetPassed} cap=${capPassed}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
