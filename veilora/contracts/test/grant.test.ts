import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keccak256, toHex } from "viem";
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
} from "./helpers.ts";

const suite = await deploySuite();
const [owner, alice, bob, carol, recipient, outsider] = suite.wallets;
const POLICY_ID = keccak256(toHex("grant"));
const POLICY_VERSION = keccak256(toHex("grant-v1.4"));
const PROGRAM_ID = keccak256(toHex("public-goods"));

let orgId: `0x${string}`;
let ready = false;

async function setup() {
  if (ready) return;
  orgId = await registerOrg(suite, owner.account.address, "grants");
  await registerPolicy(suite, orgId, POLICY_ID, POLICY_VERSION);
  await grantRole(suite, orgId, ROLE_APPROVER, bob.account.address);
  await grantRole(suite, orgId, ROLE_APPROVER, carol.account.address);

  const mint = await encryptU64(suite, 50_000_000n, suite.token.address, owner.account.address);
  await suite.wait(await suite.token.write.mint([owner.account.address, mint.externalEuint64, mint.inputProof], { account: owner.account.address }));
  const fund = await encryptU64(suite, 50_000_000n, suite.treasury.address, owner.account.address);
  await suite.wait(await suite.treasury.write.fund([orgId, fund.externalEuint64, fund.inputProof], { account: owner.account.address }));

  const ceiling = await encryptU64(suite, 25_000_000n, suite.grant.address, owner.account.address);
  await suite.wait(
    await suite.grant.write.createProgram(
      [orgId, PROGRAM_ID, POLICY_ID, POLICY_VERSION, ceiling.externalEuint64, ceiling.inputProof],
      { account: owner.account.address },
    ),
  );
  ready = true;
}

async function requestGrant(amount: bigint) {
  const enc = await encryptU64(suite, amount, suite.grant.address, owner.account.address);
  const before = await suite.grant.read.grantCount();
  await suite.wait(
    await suite.grant.write.requestGrant(
      [orgId, PROGRAM_ID, recipient.account.address, enc.externalEuint64, enc.inputProof],
      { account: owner.account.address },
    ),
  );
  const grantId = before + 1n;
  return { grantId };
}

describe("VeilGrantManager", () => {
  it("runs grant allocation: ceiling verdict, approvals and disbursement with evidence", async () => {
    await setup();
    const { grantId } = await requestGrant(1_850_000n);
    let grant = await suite.grant.read.getGrant([grantId]);
    assert.equal(grant[4], 1); // PendingApproval
    const { checkSignaturesArgs } = await decryptPublicBoolWithSignatures(suite, grant[6]);
    const evidenceBefore = await suite.auditRegistry.read.evidenceCount();

    await suite.wait(
      await suite.grant.write.finalizeCeilingVerdict(
        [grantId, checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );
    grant = await suite.grant.read.getGrant([grantId]);
    assert.equal(grant[4], 2); // Approved
    assert.equal(grant[8], true);

    const reqId = grant[3];
    await assert.rejects(suite.grant.write.disburseGrant([grantId], { account: owner.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: bob.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: carol.account.address }));
    await assert.rejects(suite.grant.write.disburseGrant([grantId], { account: outsider.account.address }));
    await suite.wait(await suite.grant.write.disburseGrant([grantId], { account: owner.account.address }));

    grant = await suite.grant.read.getGrant([grantId]);
    assert.equal(grant[4], 4); // Disbursed
    const balanceHandle = await suite.token.read.confidentialBalanceOf([recipient.account.address]);
    assert.equal(await readClearU64(suite, balanceHandle), 1_850_000n);
    assert.equal(await suite.auditRegistry.read.evidenceCount(), evidenceBefore + 1n);
    await assert.rejects(suite.grant.write.disburseGrant([grantId], { account: owner.account.address }));
  });

  it("rejects an allocation above the encrypted program ceiling", async () => {
    await setup();
    const { grantId } = await requestGrant(30_000_000n);
    const grant = await suite.grant.read.getGrant([grantId]);
    const { clearValue, checkSignaturesArgs } = await decryptPublicBoolWithSignatures(suite, grant[6]);
    assert.equal(clearValue, false);
    await suite.wait(
      await suite.grant.write.finalizeCeilingVerdict(
        [grantId, checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );
    const after = await suite.grant.read.getGrant([grantId]);
    assert.equal(after[4], 3); // Rejected
    await assert.rejects(suite.grant.write.disburseGrant([grantId], { account: owner.account.address }));
  });

  it("blocks disbursement when an approver rejects the request", async () => {
    await setup();
    const { grantId } = await requestGrant(500_000n);
    const grant = await suite.grant.read.getGrant([grantId]);
    const { checkSignaturesArgs } = await decryptPublicBoolWithSignatures(suite, grant[6]);
    await suite.wait(
      await suite.grant.write.finalizeCeilingVerdict(
        [grantId, checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );
    await suite.wait(await suite.approvalManager.write.decide([grant[3], false], { account: bob.account.address }));
    await assert.rejects(suite.grant.write.disburseGrant([grantId], { account: owner.account.address }));
  });

  it("requires controller permission to create programs", async () => {
    await setup();
    const ceiling = await encryptU64(suite, 1_000n, suite.grant.address, outsider.account.address);
    await assert.rejects(
      suite.grant.write.createProgram(
        [orgId, keccak256(toHex("unauth-program")), POLICY_ID, POLICY_VERSION, ceiling.externalEuint64, ceiling.inputProof],
        { account: outsider.account.address },
      ),
    );
  });
});
