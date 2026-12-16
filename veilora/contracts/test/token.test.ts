import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deploySuite, encryptU64, readClearU64 } from "./helpers.ts";

const suite = await deploySuite();
const [owner, alice, bob] = suite.wallets;

async function mint(to: `0x${string}`, amount: bigint) {
  const enc = await encryptU64(suite, amount, suite.token.address, owner.account.address);
  await suite.wait(await suite.token.write.mint([to, enc.externalEuint64, enc.inputProof], { account: owner.account.address }));
}

async function balanceOf(who: `0x${string}`): Promise<bigint> {
  const handle = await suite.token.read.confidentialBalanceOf([who]);
  return readClearU64(suite, handle);
}

describe("VeilConfidentialToken", () => {
  it("mints, transfers and lets users user-decrypt their own balance", async () => {
    await mint(alice.account.address, 1000n);
    const enc = await encryptU64(suite, 400n, suite.token.address, alice.account.address);
    await suite.wait(
      await suite.token.write.confidentialTransfer([bob.account.address, enc.externalEuint64, enc.inputProof], {
        account: alice.account.address,
      }),
    );
    const aliceHandle = await suite.token.read.confidentialBalanceOf([alice.account.address]);
    const bobHandle = await suite.token.read.confidentialBalanceOf([bob.account.address]);
    const aliceClear = await suite.fhevm.helpers.decryptUint64({
      euint64: aliceHandle,
      contractAddress: suite.token.address,
      userAddress: alice.account.address,
    });
    assert.equal(aliceClear, 600n);
    assert.equal(await readClearU64(suite, bobHandle), 400n);
  });

  it("clamps overspend transfers to zero without underflow", async () => {
    const aliceBefore = await balanceOf(alice.account.address);
    const bobBefore = await balanceOf(bob.account.address);
    const enc = await encryptU64(suite, 999_999n, suite.token.address, alice.account.address);
    await suite.wait(
      await suite.token.write.confidentialTransfer([bob.account.address, enc.externalEuint64, enc.inputProof], {
        account: alice.account.address,
      }),
    );
    assert.equal(await balanceOf(alice.account.address), aliceBefore);
    assert.equal(await balanceOf(bob.account.address), bobBefore);
  });

  it("rejects unauthorized module calls and unauthorized minting", async () => {
    const enc = await encryptU64(suite, 10n, suite.token.address, owner.account.address);
    await assert.rejects(
      suite.token.write.mint([alice.account.address, enc.externalEuint64, enc.inputProof], {
        account: alice.account.address,
      }),
    );
    await assert.rejects(
      suite.token.write.confidentialTransferFrom([alice.account.address, bob.account.address, enc.externalEuint64], {
        account: alice.account.address,
      }),
    );
  });

  it("reports uninitialized balances", async () => {
    assert.equal(await suite.token.read.isBalanceInitialized([bob.account.address]), true);
    const [, , , , unfunded] = suite.wallets;
    assert.equal(await suite.token.read.isBalanceInitialized([unfunded.account.address]), false);
  });
});
