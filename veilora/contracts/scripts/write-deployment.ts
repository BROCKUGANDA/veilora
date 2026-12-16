/* Verifies an Ignition deployment on BNB Smart Chain testnet and writes deployments/bscTestnet.json.
   Run after: npx hardhat ignition deploy --profile production --network bscTestnet ignition/modules/Veilora.ts */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, http, isAddress, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { CONTRACTS_DIR, DEPLOYMENT_PATH, loadEnv, requireEnv, type DeploymentManifest } from "./utils.ts";

const CONTRACT_NAMES = [
  "VeilConfidentialToken",
  "VeilOrganizationRegistry",
  "VeilPolicyEngine",
  "VeilApprovalManager",
  "VeilAuditRegistry",
  "VeilConfidentialTreasury",
  "VeilPayrollManager",
  "VeilGrantManager",
  "VeilProcurementManager",
  "VeilPolicyGuard",
] as const;

async function main() {
  loadEnv();
  const rpc = requireEnv("BSC_TESTNET_RPC_URL");
  const pk = requireEnv("BSC_TESTNET_PRIVATE_KEY") as `0x${string}`;
  const deployer = privateKeyToAccount(pk).address;
  const client = createPublicClient({ chain: bscTestnet, transport: http(rpc) });

  const chainId = await client.getChainId();
  if (chainId !== 97) throw new Error(`Expected BSC testnet chainId 97, got ${chainId}`);

  const ignitionFile = join(CONTRACTS_DIR, "ignition", "deployments", `chain-${chainId}`, "deployed_addresses.json");
  if (!existsSync(ignitionFile)) {
    throw new Error(`Ignition deployment not found at ${ignitionFile}. Deploy first.`);
  }
  const raw = JSON.parse(readFileSync(ignitionFile, "utf8")) as Record<string, string>;
  const contracts: Record<string, string> = {};
  for (const name of CONTRACT_NAMES) {
    const addr = raw[`VeiloraModule#${name}`];
    if (!addr || !isAddress(addr)) throw new Error(`Missing address for ${name} in Ignition output`);
    const code = await client.getCode({ address: addr as Address });
    if (!code || code === "0x") throw new Error(`No bytecode at ${name} address ${addr} — deployment failed or wrong network`);
    contracts[name] = addr;
  }

  const blockNumber = await client.getBlockNumber();
  const manifest: DeploymentManifest = {
    status: "deployed",
    chainId,
    deployedAt: new Date().toISOString(),
    deployer,
    blockNumber: blockNumber.toString(),
    contracts,
  };
  writeFileSync(DEPLOYMENT_PATH, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`Wrote deployment manifest: ${DEPLOYMENT_PATH}`);
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
