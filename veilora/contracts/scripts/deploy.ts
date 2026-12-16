/* VEILORA fhEVM scaffold deployment script.
   SCAFFOLD NOTICE: this sandbox never runs it. On a real machine with the
   @fhevm/hardhat-plugin installed and .env filled, it deploys the full set:
   token → modules whitelisted → vault / payroll / procurement / policy guard. */

import { network, ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`\nVEILORA fhEVM scaffold deploy → network "${network.name}"`);
  console.log(`Deployer: ${deployer.address}\n`);
  if (network.name !== "hardhat" && network.name !== "localhost") {
    const env = (network as unknown as { config?: { fhevmEnvironment?: Record<string, string> } }).config?.fhevmEnvironment ?? {};
    const missing = Object.entries(env).filter(([, v]) => !v);
    if (missing.length > 0) {
      throw new Error(
        `fhevmEnvironment incomplete for ${network.name}: missing ${missing.map(([k]) => k).join(", ")}. ` +
        "Copy the official coprocessor addresses from the Zama deployment sheet — never invent them.",
      );
    }
  }

  const MockConfidentialERC20 = await ethers.getContractFactory("MockConfidentialERC20");
  const token = await MockConfidentialERC20.deploy(deployer.address);
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  console.log("MockConfidentialERC20      :", tokenAddr);

  const Vault = await ethers.getContractFactory("ConfidentialTreasuryVault");
  const vault = await Vault.deploy(tokenAddr);
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();
  console.log("ConfidentialTreasuryVault  :", vaultAddr);

  const Payroll = await ethers.getContractFactory("ConfidentialPayrollSettlement");
  const payroll = await Payroll.deploy(tokenAddr);
  await payroll.waitForDeployment();
  const payrollAddr = await payroll.getAddress();
  console.log("ConfidentialPayrollSettlement:", payrollAddr);

  const Procurement = await ethers.getContractFactory("SealedBidProcurement");
  const procurement = await Procurement.deploy();
  await procurement.waitForDeployment();
  const procurementAddr = await procurement.getAddress();
  console.log("SealedBidProcurement       :", procurementAddr);

  const Guard = await ethers.getContractFactory("VeilPolicyGuard");
  const guard = await Guard.deploy();
  await guard.waitForDeployment();
  const guardAddr = await guard.getAddress();
  console.log("VeilPolicyGuard            :", guardAddr);

  /* whitelist settlement modules on the mock token */
  await (await token.setModule(vaultAddr, true)).wait();
  await (await token.setModule(payrollAddr, true)).wait();
  console.log("\nModules whitelisted. Point the app registry (lib/fhevm.ts) at these addresses.");
  console.log("NOTE: MockConfidentialERC20 is a TEST stand-in — swap for Zama's audited ConfidentialERC20 in production.\n");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
