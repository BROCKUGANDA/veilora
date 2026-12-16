import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keccak256, toHex } from "viem";
import { deploySuite, grantRole, registerOrg, ROLE_APPROVER } from "./helpers.ts";

const suite = await deploySuite();
const [owner, alice, bob, carol, outsider] = suite.wallets;
const MODULE = keccak256(toHex("payroll"));

async function createRequest(orgId: `0x${string}`, opId: `0x${string}`, required = 2, ttl = 3600) {
  const before = await suite.approvalManager.read.requestCount();
  const tx = await suite.approvalManager.write.createRequest(
    [orgId, MODULE, opId, keccak256(toHex(`payload-${opId}`)), required, ttl],
    { account: owner.account.address },
  );
  await suite.wait(tx);
  return before + 1n;
}

describe("VeilApprovalManager", () => {
  it("finalizes 2-of-2 approvals and blocks duplicate decisions", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "approval");
    await grantRole(suite, orgId, ROLE_APPROVER, alice.account.address);
    await grantRole(suite, orgId, ROLE_APPROVER, bob.account.address);
    const reqId = await createRequest(orgId, keccak256(toHex("op-1")));

    await assert.rejects(
      suite.approvalManager.write.decide([reqId, true], { account: outsider.account.address }),
    );

    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: alice.account.address }));
    assert.equal(await suite.approvalManager.read.isApproved([reqId]), false);
    await assert.rejects(
      suite.approvalManager.write.decide([reqId, true], { account: alice.account.address }),
    );
    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: bob.account.address }));
    assert.equal(await suite.approvalManager.read.isApproved([reqId]), true);
    const req = await suite.approvalManager.read.getRequest([reqId]);
    assert.equal(req[5], 2); // approvalCount
    assert.equal(req[8], 2); // Status.Approved
  });

  it("rejection is final and cancels the request", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "approval-reject");
    await grantRole(suite, orgId, ROLE_APPROVER, alice.account.address);
    await grantRole(suite, orgId, ROLE_APPROVER, bob.account.address);
    const reqId = await createRequest(orgId, keccak256(toHex("op-reject")));

    await suite.wait(await suite.approvalManager.write.decide([reqId, false], { account: alice.account.address }));
    assert.equal(await suite.approvalManager.read.isApproved([reqId]), false);
    const req = await suite.approvalManager.read.getRequest([reqId]);
    assert.equal(req[8], 3); // Status.Rejected
    await assert.rejects(
      suite.approvalManager.write.decide([reqId, true], { account: bob.account.address }),
    );
  });

  it("expiry invalidates approval authorization and expire() persists it", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "approval-expiry");
    await grantRole(suite, orgId, ROLE_APPROVER, alice.account.address);
    await grantRole(suite, orgId, ROLE_APPROVER, bob.account.address);
    const reqId = await createRequest(orgId, keccak256(toHex("op-expiry")), 2, 3600);
    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: alice.account.address }));
    await suite.wait(await suite.approvalManager.write.decide([reqId, true], { account: bob.account.address }));
    assert.equal(await suite.approvalManager.read.isApproved([reqId]), true);

    await suite.networkHelpers.time.increase(3601);
    assert.equal(await suite.approvalManager.read.isApproved([reqId]), false);
    await assert.rejects(
      suite.approvalManager.write.decide([reqId, true], { account: alice.account.address }),
    );
    await suite.wait(await suite.approvalManager.write.expire([reqId]));
    const req = await suite.approvalManager.read.getRequest([reqId]);
    assert.equal(req[8], 4); // Status.Expired
  });

  it("prevents duplicate active requests and unauthorized request creation", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "approval-dup");
    const opId = keccak256(toHex("op-dup"));
    await createRequest(orgId, opId);
    await assert.rejects(
      suite.approvalManager.write.createRequest(
        [orgId, MODULE, opId, keccak256(toHex("other")), 2, 3600],
        { account: owner.account.address },
      ),
    );
    await assert.rejects(
      suite.approvalManager.write.createRequest(
        [orgId, MODULE, keccak256(toHex("op-unauth")), keccak256(toHex("p")), 2, 3600],
        { account: outsider.account.address },
      ),
    );
    await assert.rejects(
      suite.approvalManager.write.createRequest(
        [orgId, MODULE, keccak256(toHex("op-bad-ttl")), keccak256(toHex("p")), 2, 60],
        { account: owner.account.address },
      ),
    );
  });
});
