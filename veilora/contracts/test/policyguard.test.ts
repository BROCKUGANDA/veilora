import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, keccak256, toHex } from "viem";
import {
  decryptPublicBoolWithSignatures,
  deploySuite,
  encryptU64Batch,
  encryptU64,
  readClearU64,
  registerOrg,
} from "./helpers.ts";

const suite = await deploySuite();
const [owner, alice, outsider] = suite.wallets;

async function now() {
  return (await suite.publicClient.getBlock()).timestamp;
}

async function registerMandate(orgId: `0x${string}`, agent: `0x${string}`, bitmap = 1n, ttl = 86_400n) {
  const expiresAt = (await now()) + ttl;
  const limits = await encryptU64Batch(suite, [1_000n, 300n], suite.policyGuard.address, owner.account.address);
  const before = await suite.policyGuard.read.mandateCount();
  await suite.wait(
    await suite.policyGuard.write.registerMandate(
      [orgId, agent, toHex(bitmap, { size: 32 }), expiresAt, limits.handles[0], limits.handles[1], limits.inputProof],
      { account: owner.account.address },
    ),
  );
  return { mandateId: before + 1n, expiresAt };
}

async function preauthorize(opId: `0x${string}`, mandateId: bigint, actionIndex: number, amount: bigint) {
  const enc = await encryptU64(suite, amount, suite.policyGuard.address, owner.account.address);
  await suite.wait(
    await suite.policyGuard.write.preauthorize(
      [opId, mandateId, actionIndex, enc.externalEuint64, enc.inputProof],
      { account: owner.account.address },
    ),
  );
  const pending = await suite.policyGuard.read.getPendingAuth([opId]);
  return pending[1];
}

async function finalize(opId: `0x${string}`) {
  const pending = await suite.policyGuard.read.getPendingAuth([opId]);
  const { clearValue, checkSignaturesArgs } = await decryptPublicBoolWithSignatures(suite, pending[1]);
  await suite.wait(
    await suite.policyGuard.write.finalizePreauthorization(
      [opId, checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof],
      { account: owner.account.address },
    ),
  );
  return clearValue;
}

describe("VeilPolicyGuard", () => {
  it("enforces encrypted tx and lifetime limits, rejects replay/double-consume and rejects tampered proofs", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "guard");
    const { mandateId } = await registerMandate(orgId, alice.account.address);
    const mandate = await suite.policyGuard.read.getMandate([mandateId]);
    assert.equal(mandate[3], 1); // Active
    assert.equal(await readClearU64(suite, mandate[5]), 1_000n);
    assert.equal(await readClearU64(suite, mandate[6]), 300n);

    const op1 = keccak256(toHex("op-1"));
    const okHandle = await preauthorize(op1, mandateId, 0, 200n);
    const sig = await decryptPublicBoolWithSignatures(suite, okHandle);
    assert.equal(sig.clearValue, true);

    // Tampered clear value must fail signature verification.
    const fakeFalse = encodeAbiParameters([{ type: "bool" }], [false]);
    await assert.rejects(
      suite.policyGuard.write.finalizePreauthorization([op1, fakeFalse, sig.checkSignaturesArgs.decryptionProof], {
        account: owner.account.address,
      }),
    );
    await finalize(op1);
    await suite.wait(await suite.policyGuard.write.consumePreauthorization([op1], { account: owner.account.address }));
    let after = await suite.policyGuard.read.getMandate([mandateId]);
    assert.equal(await readClearU64(suite, after[7]), 200n);

    // Double consume / duplicate opId rejected.
    await assert.rejects(suite.policyGuard.write.consumePreauthorization([op1], { account: owner.account.address }));
    await assert.rejects(preauthorize(op1, mandateId, 0, 50n));

    // Per-tx limit exceeded -> verdict false, consume rejected.
    const op2 = keccak256(toHex("op-2"));
    const ok2 = await preauthorize(op2, mandateId, 0, 400n);
    const sig2 = await decryptPublicBoolWithSignatures(suite, ok2);
    assert.equal(sig2.clearValue, false);
    await suite.wait(
      await suite.policyGuard.write.finalizePreauthorization(
        [op2, sig2.checkSignaturesArgs.abiEncodedCleartexts, sig2.checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );
    await assert.rejects(suite.policyGuard.write.consumePreauthorization([op2], { account: owner.account.address }));

    // Usage accumulates on allowed operations: 200 + 300 = 500.
    const op3 = keccak256(toHex("op-3"));
    await finalizeAndConsume(op3, mandateId, 0, 300n);
    after = await suite.policyGuard.read.getMandate([mandateId]);
    assert.equal(await readClearU64(suite, after[7]), 500n);

    // Lifetime limit: 500 + 300 = 800 ok; then 800 + 300 = 1,100 > 1,000 false.
    const op4 = keccak256(toHex("op-4"));
    await finalizeAndConsume(op4, mandateId, 0, 300n);
    const op5 = keccak256(toHex("op-5"));
    const ok5 = await preauthorize(op5, mandateId, 0, 300n);
    assert.equal((await decryptPublicBoolWithSignatures(suite, ok5)).clearValue, false);

    // Disallowed action bit rejected.
    await assert.rejects(preauthorize(keccak256(toHex("op-6")), mandateId, 1, 10n));
  });

  it("handles pause/resume, terminal revocation and expiry", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "guard-status");
    const { mandateId } = await registerMandate(orgId, alice.account.address);

    await suite.wait(await suite.policyGuard.write.setMandateStatus([mandateId, 2], { account: owner.account.address })); // Paused
    await assert.rejects(preauthorize(keccak256(toHex("paused-op")), mandateId, 0, 10n));
    await suite.wait(await suite.policyGuard.write.setMandateStatus([mandateId, 1], { account: owner.account.address })); // Active
    await suite.wait(await suite.policyGuard.write.setMandateStatus([mandateId, 3], { account: owner.account.address })); // Revoked
    await assert.rejects(suite.policyGuard.write.setMandateStatus([mandateId, 1], { account: owner.account.address }));
    await assert.rejects(preauthorize(keccak256(toHex("revoked-op")), mandateId, 0, 10n));
    await assert.rejects(
      suite.policyGuard.write.setMandateStatus([mandateId, 2], { account: outsider.account.address }),
    );

    // Expired mandate rejects new pre-authorizations.
    const short = await registerMandate(orgId, alice.account.address, 1n, 100n);
    await suite.networkHelpers.time.increase(200);
    await assert.rejects(preauthorize(keccak256(toHex("expired-op")), short.mandateId, 0, 10n));
  });

  it("rejects unauthorized mandate registration", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "guard-unauth");
    const limits = await encryptU64Batch(suite, [100n, 100n], suite.policyGuard.address, outsider.account.address);
    await assert.rejects(
      suite.policyGuard.write.registerMandate(
        [orgId, alice.account.address, toHex(1n, { size: 32 }), (await now()) + 3600n, limits.handles[0], limits.handles[1], limits.inputProof],
        { account: outsider.account.address },
      ),
    );
  });
});

async function finalizeAndConsume(opId: `0x${string}`, mandateId: bigint, actionIndex: number, amount: bigint) {
  const ok = await preauthorize(opId, mandateId, actionIndex, amount);
  const sig = await decryptPublicBoolWithSignatures(suite, ok);
  assert.equal(sig.clearValue, true);
  await suite.wait(
    await suite.policyGuard.write.finalizePreauthorization(
      [opId, sig.checkSignaturesArgs.abiEncodedCleartexts, sig.checkSignaturesArgs.decryptionProof],
      { account: owner.account.address },
    ),
  );
  await suite.wait(await suite.policyGuard.write.consumePreauthorization([opId], { account: owner.account.address }));
}
