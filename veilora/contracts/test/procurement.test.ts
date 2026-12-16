import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keccak256, toHex } from "viem";
import {
  decryptPublicU64WithSignatures,
  deploySuite,
  encryptU64,
  registerOrg,
} from "./helpers.ts";

const suite = await deploySuite();
const [owner, alice, bob, carol, outsider] = suite.wallets;

async function currentTime(): Promise<bigint> {
  const block = await suite.publicClient.getBlock();
  return block.timestamp;
}

async function commitBid(rfqId: bigint, bidder: `0x${string}`, amount: bigint) {
  const enc = await encryptU64(suite, amount, suite.procurement.address, bidder);
  await suite.wait(
    await suite.procurement.write.commitBid([rfqId, enc.externalEuint64, enc.inputProof], { account: bidder }),
  );
}

describe("VeilProcurementManager", () => {
  it("evaluates sealed bids homomorphically, reveals only the winner and discloses the amount only after award + request", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "procurement");
    const now = await currentTime();
    const before = await suite.procurement.read.rfqCount();
    await suite.wait(
      await suite.procurement.write.createRfq(
        [orgId, keccak256(toHex("Q1 audit")), now + 3600n, 7200n],
        { account: owner.account.address },
      ),
    );
    const rfqId = before + 1n;

    await commitBid(rfqId, alice.account.address, 500n);
    await commitBid(rfqId, bob.account.address, 300n);
    await commitBid(rfqId, carol.account.address, 400n);
    await assert.rejects(
      (async () => {
        const enc = await encryptU64(suite, 100n, suite.procurement.address, alice.account.address);
        return suite.procurement.write.commitBid([rfqId, enc.externalEuint64, enc.inputProof], { account: alice.account.address });
      })(),
    );

    // Bidding before close is required for evaluation.
    await assert.rejects(suite.procurement.write.evaluateLowestBid([rfqId], { account: owner.account.address }));
    await suite.networkHelpers.time.increase(3700);

    // Late bid rejected.
    await assert.rejects(
      (async () => {
        const enc = await encryptU64(suite, 100n, suite.procurement.address, outsider.account.address);
        return suite.procurement.write.commitBid([rfqId, enc.externalEuint64, enc.inputProof], { account: outsider.account.address });
      })(),
    );

    await assert.rejects(suite.procurement.write.evaluateLowestBid([rfqId], { account: outsider.account.address }));
    await suite.wait(await suite.procurement.write.evaluateLowestBid([rfqId], { account: owner.account.address }));

    const idxHandle = await suite.procurement.read.bestIdxHandleOf([rfqId]);
    const bestAmountHandle = await suite.procurement.read.bestHandleOf([rfqId]);
    const { clearValue: winnerIdx, checkSignaturesArgs } = await decryptPublicU64WithSignatures(suite, idxHandle);
    assert.equal(winnerIdx, 1n); // bob's bid (300) is lowest

    // Winning amount is NOT publicly decryptable yet; losing bids never are.
    await assert.rejects(suite.fhevm.helpers.decryptPublicUint64({ euint64: bestAmountHandle }));
    const losingBid = await suite.procurement.read.getBid([rfqId, 0]);
    await assert.rejects(suite.fhevm.helpers.decryptPublicUint64({ euint64: losingBid[1] }));

    await suite.wait(
      await suite.procurement.write.finalizeWinner(
        [rfqId, checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );
    const rfq = await suite.procurement.read.getRfq([rfqId]);
    assert.equal(rfq[4], 3); // Awarded
    assert.equal(rfq[9].toLowerCase(), bob.account.address.toLowerCase());
    assert.equal(rfq[8], 1n);
    // Still not decryptable until explicit disclosure request.
    await assert.rejects(suite.fhevm.helpers.decryptPublicUint64({ euint64: bestAmountHandle }));

    await suite.wait(await suite.procurement.write.requestAmountDisclosure([rfqId], { account: owner.account.address }));
    const amountSig = await decryptPublicU64WithSignatures(suite, bestAmountHandle);
    assert.equal(amountSig.clearValue, 300n);
    await suite.wait(
      await suite.procurement.write.discloseWinningAmount(
        [rfqId, amountSig.checkSignaturesArgs.abiEncodedCleartexts, amountSig.checkSignaturesArgs.decryptionProof],
        { account: outsider.account.address },
      ),
    );
    const finalRfq = await suite.procurement.read.getRfq([rfqId]);
    assert.equal(finalRfq[4], 4); // Disclosed
    assert.equal(finalRfq[11], 300n);
    await assert.rejects(
      suite.procurement.write.discloseWinningAmount(
        [rfqId, amountSig.checkSignaturesArgs.abiEncodedCleartexts, amountSig.checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );
  });

  it("enforces the disclosure window after award", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "procurement-window");
    const now = await currentTime();
    const before = await suite.procurement.read.rfqCount();
    await suite.wait(
      await suite.procurement.write.createRfq([orgId, keccak256(toHex("short window")), now + 600n, 3600n], {
        account: owner.account.address,
      }),
    );
    const rfqId = before + 1n;
    await commitBid(rfqId, alice.account.address, 900n);
    await suite.networkHelpers.time.increase(700);
    await suite.wait(await suite.procurement.write.evaluateLowestBid([rfqId], { account: owner.account.address }));
    const idxHandle = await suite.procurement.read.bestIdxHandleOf([rfqId]);
    const { checkSignaturesArgs } = await decryptPublicU64WithSignatures(suite, idxHandle);
    await suite.wait(
      await suite.procurement.write.finalizeWinner(
        [rfqId, checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof],
        { account: owner.account.address },
      ),
    );
    await suite.networkHelpers.time.increase(4000);
    await assert.rejects(suite.procurement.write.requestAmountDisclosure([rfqId], { account: owner.account.address }));
  });
});
