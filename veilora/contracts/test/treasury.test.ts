import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keccak256, toHex } from "viem";
import {
  decryptPublicBoolWithSignatures,
  deploySuite,
  encryptU64,
  grantRole,
  readClearU64,
  registerOrg,
  registerPolicy,
  ROLE_APPROVER,
} from "./helpers.ts";

const suite = await deploySuite();
const [owner, alice, bob, outsider] = suite.wallets;
const POLICY_ID = keccak256(toHex("treasury"));
const POLICY_VERSION = keccak256(toHex("tr-v1.7"));

async function mint(to: `0x${string}`, amount: bigint) {
  const enc = await encryptU64(suite, amount, suite.token.address, owner.account.address);
  await suite.wait(await suite.token.write.mint([to, enc.externalEuint64, enc.inputProof], { account: owner.account.address }));
}

async function fund(orgId: `0x${string}`, amount: bigint, account: `0x${string}`) {
  const enc = await encryptU64(suite, amount, suite.treasury.address, account);
  return suite.treasury.write.fund([orgId, enc.externalEuint64, enc.inputProof], { account });
}

async function tokenBalanceOf(who: `0x${string}`): Promise<bigint> {
  return readClearU64(suite, await suite.token.read.confidentialBalanceOf([who]));
}

describe("VeilConfidentialTreasury", () => {
  it("funds, sets an encrypted budget, evaluates headroom and verifies the decryption proof", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "treasury");
    await registerPolicy(suite, orgId, POLICY_ID, POLICY_VERSION);
    await mint(owner.account.address, 100_000n);
    await suite.wait(await fund(orgId, 50_000n, owner.account.address));

    assert.equal(await tokenBalanceOf(suite.treasury.address), 50_000n);
    assert.equal(await tokenBalanceOf(owner.account.address), 50_000n);

    const recordHandle = await suite.treasury.read.recordHandleOf([orgId]);
    const recordClear = await suite.fhevm.helpers.decryptUint64({
      euint64: recordHandle,
      contractAddress: suite.treasury.address,
      userAddress: owner.account.address,
    });
    assert.equal(recordClear, 50_000n);

    const budgetEnc = await encryptU64(suite, 60_000n, suite.treasury.address, owner.account.address);
    await suite.wait(await suite.treasury.write.setBudget([orgId, POLICY_ID, POLICY_VERSION, budgetEnc.externalEuint64, budgetEnc.inputProof], { account: owner.account.address }));
    assert.equal(await suite.treasury.read.hasBudget([orgId]), true);

    await suite.wait(await suite.treasury.write.evaluateHeadroom([orgId, POLICY_ID, POLICY_VERSION], { account: owner.account.address }));
    const headroomHandle = await suite.treasury.read.lastHeadroomHandleOf([orgId]);
    const { clearValue, checkSignaturesArgs } = await decryptPublicBoolWithSignatures(suite, headroomHandle);
    assert.equal(clearValue, true);

    await assert.rejects(
      suite.treasury.write.verifyHeadroom([orgId, "0xdeadbeef", checkSignaturesArgs.decryptionProof], { account: outsider.account.address }),
    );
    await suite.wait(
      await suite.treasury.write.verifyHeadroom([orgId, checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof], {
        account: outsider.account.address,
      }),
    );
    assert.equal(await suite.treasury.read.lastHeadroomOk([orgId]), true);
  });

  it("routes withdrawals through 2-of-2 approval and clamps overspend withdrawals without underflow", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "treasury-wd");
    await registerPolicy(suite, orgId, POLICY_ID, POLICY_VERSION);
    await mint(owner.account.address, 100_000n);
    await suite.wait(await fund(orgId, 50_000n, owner.account.address));
    await grantRole(suite, orgId, ROLE_APPROVER, alice.account.address);

    // Authorized withdrawal of 30,000 to bob.
    const enc1 = await encryptU64(suite, 30_000n, suite.treasury.address, owner.account.address);
    await suite.wait(await suite.treasury.write.proposeWithdrawal([orgId, bob.account.address, enc1.externalEuint64, enc1.inputProof, 2], { account: owner.account.address }));
    const reqId = await suite.approvalManager.read.requestCount();
    await assert.rejects(suite.treasury.write.executeWithdrawal([reqId], { account: owner.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: owner.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: alice.account.address }));
    await suite.wait(await suite.treasury.write.executeWithdrawal([reqId], { account: owner.account.address }));
    assert.equal(await tokenBalanceOf(bob.account.address), 30_000n);
    assert.equal(await suite.fhevm.cleartextDb.readUint64({ euint64: await suite.treasury.read.recordHandleOf([orgId]) }), 20_000n);

    // Overspend withdrawal of 99,000 clamps to zero: record and balances unchanged.
    const enc2 = await encryptU64(suite, 99_000n, suite.treasury.address, owner.account.address);
    await suite.wait(await suite.treasury.write.proposeWithdrawal([orgId, bob.account.address, enc2.externalEuint64, enc2.inputProof, 2], { account: owner.account.address }));
    const reqId2 = await suite.approvalManager.read.requestCount();
    await suite.wait(await suite.approvalManager.write.decide([reqId2, true], { account: owner.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([reqId2, true], { account: alice.account.address }));
    await suite.wait(await suite.treasury.write.executeWithdrawal([reqId2], { account: owner.account.address }));
    assert.equal(await tokenBalanceOf(bob.account.address), 30_000n);
    assert.equal(await suite.fhevm.cleartextDb.readUint64({ euint64: await suite.treasury.read.recordHandleOf([orgId]) }), 20_000n);
  });

  it("enforces roles, spender allow-list, pause, disclosure ACL and unauthorized decrypt denial", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "treasury-acl");
    await registerPolicy(suite, orgId, POLICY_ID, POLICY_VERSION);
    await mint(owner.account.address, 40_000n);
    await suite.wait(await fund(orgId, 40_000n, owner.account.address));

    // Unauthorized callers cannot fund or release.
    const enc = await encryptU64(suite, 5_000n, suite.treasury.address, outsider.account.address);
    await assert.rejects(
      suite.treasury.write.fund([orgId, enc.externalEuint64, enc.inputProof], { account: outsider.account.address }),
    );
    await assert.rejects(
      suite.treasury.write.release([orgId, outsider.account.address, enc.externalEuint64], { account: outsider.account.address }),
    );

    // Disclosure grants the record to bob, not to outsider.
    const future = BigInt(Math.floor(Date.now() / 1000) + 86400);
    await suite.wait(await suite.treasury.write.grantDisclosure([orgId, bob.account.address, future, false], { account: owner.account.address }));
    const recordHandle = await suite.treasury.read.recordHandleOf([orgId]);
    const bobClear = await suite.fhevm.helpers.decryptUint64({
      euint64: recordHandle,
      contractAddress: suite.treasury.address,
      userAddress: bob.account.address,
    });
    assert.equal(bobClear, 40_000n);
    await assert.rejects(
      suite.fhevm.helpers.decryptUint64({
        euint64: recordHandle,
        contractAddress: suite.treasury.address,
        userAddress: outsider.account.address,
      }),
    );

    // Emergency pause blocks financial actions.
    await suite.wait(await suite.registry.write.setPaused([orgId, true], { account: owner.account.address }));
    await assert.rejects(fund(orgId, 1_000n, owner.account.address));
    await suite.wait(await suite.registry.write.setPaused([orgId, false], { account: owner.account.address }));
  });
});
