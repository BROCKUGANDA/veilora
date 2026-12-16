import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keccak256, toHex, zeroAddress } from "viem";
import { deploySuite, grantRole, registerOrg, ROLE_APPROVER, ROLE_CONTROLLER, ROLE_SECURITY_ADMIN } from "./helpers.ts";

const suite = await deploySuite();
const [owner, other, security, member] = suite.wallets;

describe("VeilOrganizationRegistry", () => {
  it("registers an organization and makes the owner implicitly authorized for every role", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "reg-ok");
    const org = await suite.registry.read.getOrg([orgId]);
    assert.equal(org[0].toLowerCase(), owner.account.address.toLowerCase());
    assert.equal(org[4], true);
    assert.equal(await suite.registry.read.hasRole([orgId, ROLE_APPROVER, owner.account.address]), true);
    assert.equal(await suite.registry.read.hasRole([orgId, ROLE_CONTROLLER, owner.account.address]), true);
    assert.equal(await suite.registry.read.isActive([orgId]), true);
  });

  it("rejects duplicate registration and zero orgId", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "dup");
    await assert.rejects(
      suite.registry.write.registerOrganization([orgId, "Again", keccak256(toHex("dao"))], { account: other.account }),
    );
    await assert.rejects(
      suite.registry.write.registerOrganization([zeroAddress, "Zero", keccak256(toHex("dao"))], { account: other.account }),
    );
  });

  it("grants and revokes roles only from the owner", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "roles");
    await assert.rejects(
      suite.registry.write.grantRole([orgId, ROLE_APPROVER, member.account.address], { account: other.account }),
    );
    await grantRole(suite, orgId, ROLE_APPROVER, member.account.address);
    assert.equal(await suite.registry.read.hasRole([orgId, ROLE_APPROVER, member.account.address]), true);
    await suite.wait(await suite.registry.write.revokeRole([orgId, ROLE_APPROVER, member.account.address]));
    assert.equal(await suite.registry.read.hasRole([orgId, ROLE_APPROVER, member.account.address]), false);
  });

  it("pauses only via owner or emergency security admin and blocks unauthorized callers", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "pause");
    await assert.rejects(suite.registry.write.setPaused([orgId, true], { account: other.account }));
    await grantRole(suite, orgId, ROLE_SECURITY_ADMIN, security.account.address);
    await suite.wait(await suite.registry.write.setPaused([orgId, true], { account: security.account.address }));
    assert.equal(await suite.registry.read.isActive([orgId]), false);
    await assert.rejects(suite.registry.write.setPaused([orgId, false], { account: other.account }));
    await suite.wait(await suite.registry.write.setPaused([orgId, false], { account: owner.account.address }));
    assert.equal(await suite.registry.read.isActive([orgId]), true);
  });

  it("transfers ownership and rejects zero address", async () => {
    const orgId = await registerOrg(suite, owner.account.address, "transfer");
    await assert.rejects(suite.registry.write.transferOwnership([orgId, zeroAddress]));
    await suite.wait(await suite.registry.write.transferOwnership([orgId, other.account.address]));
    assert.equal((await suite.registry.read.ownerOf([orgId])).toLowerCase(), other.account.address.toLowerCase());
    assert.equal(await suite.registry.read.hasRole([orgId, ROLE_CONTROLLER, other.account.address]), true);
    assert.equal(await suite.registry.read.hasRole([orgId, ROLE_CONTROLLER, owner.account.address]), false);
  });
});
