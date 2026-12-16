/* Shared Hardhat 3 test helpers for the VEILORA contract suite. */
import { network } from "hardhat";
import { keccak256, toHex, type Address, type Hash, type TransactionReceipt } from "viem";

export const ROLE_CONTROLLER = keccak256(toHex("VEIL_CONTROLLER"));
export const ROLE_PAYROLL_ADMIN = keccak256(toHex("VEIL_PAYROLL_ADMIN"));
export const ROLE_APPROVER = keccak256(toHex("VEIL_APPROVER"));
export const ROLE_AUDITOR = keccak256(toHex("VEIL_AUDITOR"));
export const ROLE_SECURITY_ADMIN = keccak256(toHex("VEIL_SECURITY_ADMIN"));

let orgCounter = 0;
export function newOrgId(label = "org"): `0x${string}` {
  orgCounter += 1;
  return keccak256(toHex(`${label}-${orgCounter}-${Date.now()}`));
}

export async function createConnection() {
  const conn = await network.create();
  const viem = conn.viem;
  const fhevm = conn.fhevm;
  const publicClient = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();
  const wait = async (hash: Hash): Promise<TransactionReceipt> =>
    publicClient.waitForTransactionReceipt({ hash });
  const networkHelpers = (conn as unknown as {
    networkHelpers: { time: { increase(seconds: number): Promise<void> } };
  }).networkHelpers;
  return { ...conn, publicClient, wallets, wait, fhevm, networkHelpers };
}

type Connection = Awaited<ReturnType<typeof createConnection>>;

/** Deploy the full suite and wire module permissions (mirrors ignition/modules/Veilora.ts). */
export async function deploySuite(conn?: Connection) {
  const c = conn ?? (await createConnection());
  const { viem } = c;
  const token = await viem.deployContract("VeilConfidentialToken");
  const registry = await viem.deployContract("VeilOrganizationRegistry");
  const policyEngine = await viem.deployContract("VeilPolicyEngine", [registry.address]);
  const approvalManager = await viem.deployContract("VeilApprovalManager", [registry.address]);
  const auditRegistry = await viem.deployContract("VeilAuditRegistry");
  const treasury = await viem.deployContract("VeilConfidentialTreasury", [
    token.address,
    registry.address,
    policyEngine.address,
    approvalManager.address,
    auditRegistry.address,
  ]);
  const payroll = await viem.deployContract("VeilPayrollManager", [
    registry.address,
    policyEngine.address,
    approvalManager.address,
    auditRegistry.address,
    treasury.address,
  ]);
  const grant = await viem.deployContract("VeilGrantManager", [
    registry.address,
    policyEngine.address,
    approvalManager.address,
    auditRegistry.address,
    treasury.address,
  ]);
  const procurement = await viem.deployContract("VeilProcurementManager", [registry.address, auditRegistry.address]);
  const policyGuard = await viem.deployContract("VeilPolicyGuard", [registry.address, auditRegistry.address]);

  await c.wait(await token.write.setModule([treasury.address as Address, true]));
  await c.wait(await treasury.write.setSpender([payroll.address as Address, true]));
  await c.wait(await treasury.write.setSpender([grant.address as Address, true]));
  await c.wait(await approvalManager.write.setModule([payroll.address as Address, true]));
  await c.wait(await approvalManager.write.setModule([grant.address as Address, true]));
  await c.wait(await approvalManager.write.setModule([treasury.address as Address, true]));
  await c.wait(await auditRegistry.write.setWriter([payroll.address as Address, true]));
  await c.wait(await auditRegistry.write.setWriter([grant.address as Address, true]));
  await c.wait(await auditRegistry.write.setWriter([treasury.address as Address, true]));
  await c.wait(await auditRegistry.write.setWriter([procurement.address as Address, true]));
  await c.wait(await auditRegistry.write.setWriter([policyGuard.address as Address, true]));

  return {
    ...c,
    token,
    registry,
    policyEngine,
    approvalManager,
    auditRegistry,
    treasury,
    payroll,
    grant,
    procurement,
    policyGuard,
  };
}

type Suite = Awaited<ReturnType<typeof deploySuite>>;

export async function registerOrg(suite: Suite, owner: Address, label = "org") {
  const orgId = newOrgId(label);
  await suite.wait(
    await suite.registry.write.registerOrganization([orgId, "Test Org", keccak256(toHex("dao"))], { account: owner }),
  );
  return orgId;
}

export async function grantRole(suite: Suite, orgId: `0x${string}`, role: `0x${string}`, account: Address) {
  await suite.wait(await suite.registry.write.grantRole([orgId, role, account]));
}

export async function registerPolicy(
  suite: Suite,
  orgId: `0x${string}`,
  policyId: `0x${string}`,
  version: `0x${string}`,
) {
  const rulesHash = keccak256(toHex(`rules-${policyId}-${version}`));
  await suite.wait(await suite.policyEngine.write.registerPolicyVersion([orgId, policyId, version, rulesHash]));
  return rulesHash;
}

export async function encryptU64(suite: Suite, value: bigint | number, contractAddress: Address, userAddress: Address) {
  return suite.fhevm.helpers.encryptUint64({ value, contractAddress, userAddress });
}

interface BatchEncryptClient {
  encryptValues(args: {
    values: readonly { type: "euint64"; value: bigint }[];
    contractAddress: Address;
    userAddress: Address;
  }): Promise<{ encryptedValues: readonly `0x${string}`[]; inputProof: `0x${string}` }>;
}

export async function encryptU64Batch(
  suite: Suite,
  values: (bigint | number)[],
  contractAddress: Address,
  userAddress: Address,
): Promise<{ handles: `0x${string}`[]; inputProof: `0x${string}` }> {
  const client = suite.fhevm.client as unknown as BatchEncryptClient;
  const res = await client.encryptValues({
    values: values.map((v) => ({ type: "euint64" as const, value: BigInt(v) })),
    contractAddress,
    userAddress,
  });
  return { handles: [...res.encryptedValues], inputProof: res.inputProof };
}

export async function decryptPublicBoolWithSignatures(suite: Suite, handle: `0x${string}`) {
  return suite.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
}

export async function decryptPublicU64WithSignatures(suite: Suite, handle: `0x${string}`) {
  return suite.fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: handle });
}

export async function readClearU64(suite: Suite, handle: `0x${string}`): Promise<bigint> {
  return suite.fhevm.cleartextDb.readUint64({ euint64: handle });
}

export async function readClearBool(suite: Suite, handle: `0x${string}`): Promise<boolean> {
  return suite.fhevm.cleartextDb.readBool({ ebool: handle });
}
