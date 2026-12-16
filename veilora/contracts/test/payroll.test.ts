import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, keccak256, toHex } from "viem";
import {
  decryptPublicBoolWithSignatures,
  deploySuite,
  encryptU64,
  encryptU64Batch,
  grantRole,
  readClearU64,
  registerOrg,
  registerPolicy,
  ROLE_APPROVER,
  ROLE_PAYROLL_ADMIN,
} from "./helpers.ts";

const suite = await deploySuite();
const [owner, alice, bob, carol, dave, eve] = suite.wallets;
const POLICY_ID = keccak256(toHex("comp"));
const POLICY_VERSION = keccak256(toHex("comp-v3.2"));
const PERIOD = keccak256(toHex("December 2026"));
const BUDGET = 8_000_000n; // $80,000.00
const CAP = 600_000n; // $6,000.00

let setupDone = false;
let orgId: `0x${string}`;
let treasuryFunded = false;

async function setup() {
  if (setupDone) return;
  orgId = await registerOrg(suite, owner.account.address, "payroll");
  await registerPolicy(suite, orgId, POLICY_ID, POLICY_VERSION);
  await grantRole(suite, orgId, ROLE_PAYROLL_ADMIN, alice.account.address);
  await grantRole(suite, orgId, ROLE_APPROVER, bob.account.address);
  await grantRole(suite, orgId, ROLE_APPROVER, carol.account.address);

  // Mint 10,000,000 cents ($100,000) to owner and fund treasury.
  const mintEnc = await encryptU64(suite, 10_000_000n, suite.token.address, owner.account.address);
  await suite.wait(await suite.token.write.mint([owner.account.address, mintEnc.externalEuint64, mintEnc.inputProof], { account: owner.account.address }));
  const fundEnc = await encryptU64(suite, 10_000_000n, suite.treasury.address, owner.account.address);
  await suite.wait(await suite.treasury.write.fund([orgId, fundEnc.externalEuint64, fundEnc.inputProof], { account: owner.account.address }));
  treasuryFunded = true;

  const pol = await encryptU64Batch(suite, [BUDGET, CAP], suite.payroll.address, owner.account.address);
  await suite.wait(
    await suite.payroll.write.setPolicy(
      [orgId, POLICY_ID, POLICY_VERSION, pol.handles[0], pol.handles[1], pol.inputProof],
      { account: owner.account.address },
    ),
  );
  setupDone = true;
}

async function createBatch(amounts: bigint[], recipients: `0x${string}`[]) {
  await setup();
  const enc = await encryptU64Batch(suite, amounts, suite.payroll.address, alice.account.address);
  const before = await suite.payroll.read.batchCount();
  const tx = await suite.payroll.write.createBatch(
    [orgId, PERIOD, recipients, enc.handles, enc.inputProof],
    { account: alice.account.address },
  );
  await suite.wait(tx);
  const batchId = before + 1n;
  return { batchId, txHash: tx };
}

async function approveAndFinalize(batchId: bigint) {
  const meta = await suite.payroll.read.getBatchMeta([batchId]);
  const budget = await decryptPublicBoolWithSignatures(suite, meta[8]);
  const cap = await decryptPublicBoolWithSignatures(suite, meta[9]);
  return { meta, budget, cap };
}

describe("VeilPayrollManager (flagship confidential payroll)", () => {
  it("requires an active registered policy version before setPolicy", async () => {
    const otherOrg = await registerOrg(suite, owner.account.address, "payroll-nopolicy");
    const pol = await encryptU64Batch(suite, [BUDGET, CAP], suite.payroll.address, owner.account.address);
    await assert.rejects(
      suite.payroll.write.setPolicy(
        [otherOrg, POLICY_ID, POLICY_VERSION, pol.handles[0], pol.handles[1], pol.inputProof],
        { account: owner.account.address },
      ),
    );
  });

  it("runs the flagship flow: encrypt → homomorphic policy → verified verdict → 2-of-2 → settle → disclosure", async () => {
    await setup();
    const amounts = [320_000n, 280_000n, 360_000n, 250_000n];
    const recipients = [bob, carol, dave, eve].map((w) => w.account.address);
    const { batchId } = await createBatch(amounts, recipients);

    let meta = await suite.payroll.read.getBatchMeta([batchId]);
    assert.equal(meta[2], 1); // Created
    assert.equal(meta[3], 4);
    assert.equal(await readClearU64(suite, meta[7]), 1_210_000n);

    // Tampered clear value must fail signature verification.
    const realBudget = await decryptPublicBoolWithSignatures(suite, meta[8]);
    const realCap = await decryptPublicBoolWithSignatures(suite, meta[9]);
    assert.equal(realBudget.clearValue, true);
    assert.equal(realCap.clearValue, true);
    const fakeFalse = encodeAbiParameters([{ type: "bool" }], [false]);
    await assert.rejects(
      suite.payroll.write.finalizePolicyVerdict(
        [batchId, fakeFalse, realBudget.checkSignaturesArgs.decryptionProof, realCap.checkSignaturesArgs.abiEncodedCleartexts, realCap.checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );

    const evidenceBefore = await suite.auditRegistry.read.evidenceCount();
    await suite.wait(
      await suite.payroll.write.finalizePolicyVerdict(
        [
          batchId,
          realBudget.checkSignaturesArgs.abiEncodedCleartexts,
          realBudget.checkSignaturesArgs.decryptionProof,
          realCap.checkSignaturesArgs.abiEncodedCleartexts,
          realCap.checkSignaturesArgs.decryptionProof,
        ],
        { account: owner.account.address },
      ),
    );
    meta = await suite.payroll.read.getBatchMeta([batchId]);
    assert.equal(meta[2], 2); // PolicyChecked
    assert.equal(meta[10], true);
    assert.equal(meta[11], true);
    assert.equal(meta[12], true);
    assert.equal(await suite.auditRegistry.read.evidenceCount(), evidenceBefore + 1n);

    // Request approval (payroll admin), then 2-of-2 approvers.
    await suite.wait(await suite.payroll.write.requestBatchApproval([batchId], { account: alice.account.address }));
    const approvalReq = await suite.approvalManager.read.requestCount();
    meta = await suite.payroll.read.getBatchMeta([batchId]);
    assert.equal(meta[2], 4); // PendingApproval

    await assert.rejects(suite.payroll.write.settleBatch([batchId], { account: owner.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([approvalReq, true], { account: bob.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([approvalReq, true], { account: carol.account.address }));
    assert.equal(await suite.approvalManager.read.isApproved([approvalReq]), true);

    // Settlement moves encrypted amounts from treasury to recipients; only controller/owner may execute.
    await assert.rejects(suite.payroll.write.settleBatch([batchId], { account: alice.account.address }));
    const settledTx = await suite.payroll.write.settleBatch([batchId], { account: owner.account.address });
    await suite.wait(settledTx);
    meta = await suite.payroll.read.getBatchMeta([batchId]);
    assert.equal(meta[2], 5); // Settled

    for (let i = 0; i < recipients.length; i++) {
      const bal = await suite.token.read.confidentialBalanceOf([recipients[i]]);
      assert.equal(await readClearU64(suite, bal), amounts[i]);
    }
    assert.equal(
      await suite.fhevm.cleartextDb.readUint64({ euint64: await suite.treasury.read.recordHandleOf([orgId]) }),
      10_000_000n - 1_210_000n,
    );
    await assert.rejects(suite.payroll.write.settleBatch([batchId], { account: owner.account.address }));

    // Authorized aggregate disclosure: grantee can user-decrypt the total; outsider cannot.
    await suite.wait(await suite.payroll.write.grantDisclosure([batchId, bob.account.address], { account: owner.account.address }));
    assert.equal(await suite.payroll.read.canUserDecryptTotal([batchId, bob.account.address]), true);
    assert.equal(await suite.payroll.read.canUserDecryptTotal([batchId, eve.account.address]), false);
    const totalHandle = (await suite.payroll.read.getBatchMeta([batchId]))[7];
    const decryptedTotal = await suite.fhevm.helpers.decryptUint64({
      euint64: totalHandle,
      contractAddress: suite.payroll.address,
      userAddress: bob.account.address,
    });
    assert.equal(decryptedTotal, 1_210_000n);
    await assert.rejects(
      suite.fhevm.helpers.decryptUint64({
        euint64: totalHandle,
        contractAddress: suite.payroll.address,
        userAddress: eve.account.address,
      }),
    );
  });

  it("fails policy honestly when a per-contributor cap is exceeded and blocks approval", async () => {
    await setup();
    const overCap = [200_000n, 700_000n]; // second entry > CAP (600,000)
    const { batchId } = await createBatch(overCap, [bob.account.address, carol.account.address]);
    const { budget, cap } = await approveAndFinalize(batchId);
    assert.equal(budget.clearValue, true);
    assert.equal(cap.clearValue, false);
    await suite.wait(
      await suite.payroll.write.finalizePolicyVerdict(
        [
          batchId,
          budget.checkSignaturesArgs.abiEncodedCleartexts,
          budget.checkSignaturesArgs.decryptionProof,
          cap.checkSignaturesArgs.abiEncodedCleartexts,
          cap.checkSignaturesArgs.decryptionProof,
        ],
        { account: owner.account.address },
      ),
    );
    const meta = await suite.payroll.read.getBatchMeta([batchId]);
    assert.equal(meta[2], 3); // PolicyFailed
    await assert.rejects(
      suite.payroll.write.requestBatchApproval([batchId], { account: alice.account.address }),
    );
  });

  it("enforces role checks on batch creation and policy setup", async () => {
    await setup();
    const enc = await encryptU64Batch(suite, [100_000n], suite.payroll.address, eve.account.address);
    await assert.rejects(
      suite.payroll.write.createBatch([orgId, PERIOD, [bob.account.address], enc.handles, enc.inputProof], {
        account: eve.account.address,
      }),
    );
    const pol = await encryptU64Batch(suite, [BUDGET, CAP], suite.payroll.address, alice.account.address);
    await assert.rejects(
      suite.payroll.write.setPolicy(
        [orgId, POLICY_ID, POLICY_VERSION, pol.handles[0], pol.handles[1], pol.inputProof],
        { account: alice.account.address },
      ),
    );
  });

  it("processes a 24-contributor batch under default HCU limits", async () => {
    await setup();
    const amounts = Array.from({ length: 24 }, (_, i) => BigInt(200_000 + i * 10_000));
    const sum = amounts.reduce((a, b) => a + b, 0n); // 5,960,000 < 8,000,000 budget, each <= 600,000 cap
    const recipients = Array.from({ length: 24 }, () => owner.account.address);
    const { batchId, txHash } = await createBatch(amounts, recipients);

    const createHcu = await suite.fhevm.computeTransactionHCU(txHash);
    assert.ok(createHcu.globalHCU < 20_000_000, `createBatch HCU ${createHcu.globalHCU} exceeded 20M`);
    assert.ok(createHcu.maxHCUDepth < 5_000_000, `createBatch depth ${createHcu.maxHCUDepth} exceeded 5M`);

    const meta = await suite.payroll.read.getBatchMeta([batchId]);
    assert.equal(meta[3], 24);
    assert.equal(await readClearU64(suite, meta[7]), sum);
    const { budget, cap } = await approveAndFinalize(batchId);
    assert.equal(budget.clearValue, true);
    assert.equal(cap.clearValue, true);

    // Complete the batch in HCU-safe chunks: each tx resets Zama's transient depth meter.
    await suite.wait(
      await suite.payroll.write.finalizePolicyVerdict(
        [
          batchId,
          budget.checkSignaturesArgs.abiEncodedCleartexts,
          budget.checkSignaturesArgs.decryptionProof,
          cap.checkSignaturesArgs.abiEncodedCleartexts,
          cap.checkSignaturesArgs.decryptionProof,
        ],
        { account: owner.account.address },
      ),
    );
    await suite.wait(await suite.payroll.write.requestBatchApproval([batchId], { account: alice.account.address }));
    const approvalReq = await suite.approvalManager.read.requestCount();
    await suite.wait(await suite.approvalManager.write.decide([approvalReq, true], { account: bob.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([approvalReq, true], { account: carol.account.address }));

    let chunks = 0;
    let settledMeta = await suite.payroll.read.getBatchMeta([batchId]);
    while (settledMeta[2] !== 5) {
      const settleTx = await suite.payroll.write.settleBatch([batchId], { account: owner.account.address });
      await suite.wait(settleTx);
      chunks += 1;
      const settleHcu = await suite.fhevm.computeTransactionHCU(settleTx);
      assert.ok(Number(settleHcu.globalHCU) < 20_000_000, `settle chunk HCU ${settleHcu.globalHCU} exceeded 20M`);
      assert.ok(Number(settleHcu.maxHCUDepth) < 5_000_000, `settle chunk depth ${settleHcu.maxHCUDepth} exceeded 5M`);
      settledMeta = await suite.payroll.read.getBatchMeta([batchId]);
      assert.ok(chunks < 10, "chunked settlement did not converge");
    }
    assert.equal(chunks, 3);
    assert.equal(Number(settledMeta[15]), 24);
  });
});
