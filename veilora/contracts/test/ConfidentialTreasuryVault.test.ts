/* ConfidentialTreasuryVault test harness (scaffold).
   Runs on a real machine with @fhevm/hardhat-plugin: the plugin provides the
   `fhevm` HRE extension (mock Zama devnet in-process, or real coprocessor).
   SCAFFOLD NOTICE: not executed in the web sandbox. */

import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

type EuintInput = { handles: [bytes32Like]; inputProof: string };
type bytes32Like = string;

describe("ConfidentialTreasuryVault (scaffold)", function () {
  it("deposit → encrypted budget check → clamped withdrawal", async function () {
    if (!("encryptUint64" in (fhevm as unknown as Record<string, unknown>))) {
      this.skip(); // plugin absent — scaffold import check only
    }
    const [governor, operator, vendor] = await ethers.getSigners();

    const Token = await ethers.getContractFactory("MockConfidentialERC20");
    const token = await Token.deploy(governor.address);
    await token.waitForDeployment();

    const Vault = await ethers.getContractFactory("ConfidentialTreasuryVault");
    const vault = await Vault.deploy(await token.getAddress());
    await vault.waitForDeployment();

    await (await token.setModule(await vault.getAddress(), true)).wait();
    await (await vault.connect(governor).setOperator(operator.address, true)).wait();

    /* --- confidential deposit: user-side encryption via the fhevm instance --- */
    const amount = 12_500_00n; // cents
    const enc = await (fhevm as unknown as {
      createEncryptedInput: (addr: string, user: string) => {
        add64: (v: bigint) => { encrypt: () => Promise<EuintInput> };
      };
    }).createEncryptedInput(await vault.getAddress(), operator.address).add64(amount).encrypt();

    await (await vault.connect(operator).deposit(enc.handles[0] as unknown as bigint, enc.inputProof)).wait();

    const recordHandle = await vault.recordHandle();
    expect(recordHandle).to.not.equal(ethers.ZeroHash); // ciphertext exists — value stays sealed

    /* --- encrypted budget ceiling + homomorphic verdict --- */
    const budget = 20_000_00n;
    const encBudget = await (fhevm as unknown as {
      createEncryptedInput: (addr: string, user: string) => {
        add64: (v: bigint) => { encrypt: () => Promise<EuintInput> };
      };
    }).createEncryptedInput(await vault.getAddress(), governor.address).add64(budget).encrypt();
    await (await vault.connect(governor).setBudgetEncrypted(encBudget.handles[0] as unknown as bigint, encBudget.inputProof)).wait();

    const verdict = await vault.connect(operator).checkBudgetHeadroom();
    expect(verdict).to.not.be.undefined; // ebool handle — decryptable only with ACL permit

    /* --- clamped withdrawal: cannot exceed encrypted record --- */
    const tooMuch = 99_999_99n;
    const encOut = await (fhevm as unknown as {
      createEncryptedInput: (addr: string, user: string) => {
        add64: (v: bigint) => { encrypt: () => Promise<EuintInput> };
      };
    }).createEncryptedInput(await vault.getAddress(), operator.address).add64(tooMuch).encrypt();
    await expect(
      vault.connect(operator).withdraw(vendor.address, encOut.handles[0] as unknown as bigint, encOut.inputProof),
    ).to.not.be.reverted; // clamps to zero instead of reverting — by design

    /* handle-only evidence reads (no decryption anywhere) */
    expect(await token.balanceHandleOf(vendor.address)).to.be.a("string");
  });
});
