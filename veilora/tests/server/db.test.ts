import { beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests } from "@/lib/server/db";
import {
  addContributor,
  addDisclosure,
  countEvidence,
  getBatchByChainId,
  getMember,
  insertBatch,
  insertEvidence,
  insertOrganization,
  listBatches,
  listContributors,
  listEvidence,
  listMembers,
  replaceBatchEntries,
  upsertMember,
} from "@/lib/server/repo";
import { getBatchDetail } from "@/lib/server/sync";

function seedOrg(id: string, name: string, owner: string) {
  insertOrganization({ id, name, kind: "dao", ownerWallet: owner, txHash: null });
  upsertMember({ orgId: id, wallet: owner, role: "Organization owner" });
}

describe("tenant isolation and persistence", () => {
  beforeEach(() => {
    resetDbForTests(":memory:");
  });

  it("scopes every org query by org_id", () => {
    seedOrg("0xorgA", "Org A", "0xaaa");
    seedOrg("0xorgB", "Org B", "0xbbb");
    upsertMember({ orgId: "0xorgA", wallet: "0xshared", role: "Approver" });
    expect(getMember("0xorgA", "0xshared")?.role).toBe("Approver");
    expect(getMember("0xorgB", "0xshared")).toBeUndefined();
    expect(listMembers("0xorgA")).toHaveLength(2);
    expect(listMembers("0xorgB")).toHaveLength(1);

    addContributor("0xorgA", { name: "Alice", team: "Eng", wallet: "0x111" });
    addContributor("0xorgB", { name: "Bob", team: "Ops", wallet: "0x222" });
    expect(listContributors("0xorgA").map((c) => c.name)).toEqual(["Alice"]);
    expect(listContributors("0xorgB").map((c) => c.name)).toEqual(["Bob"]);

    const batchA = insertBatch({ orgId: "0xorgA", chainBatchId: 1, period: "December 2026", state: "CREATED" });
    insertBatch({ orgId: "0xorgB", chainBatchId: 1, period: "December 2026", state: "CREATED" });
    replaceBatchEntries(batchA, [{ idx: 0, contributorName: "Alice", team: "Eng", recipient: "0x111", amountHandle: "0xhandle" }]);
    expect(listBatches("0xorgA")).toHaveLength(1);
    expect(getBatchByChainId("0xorgB", 1)).toBeTruthy();
    // Cross-tenant detail lookup must fail with not_found.
    expect(() => getBatchDetail("0xorgB", 2)).toThrow();
    expect(getBatchDetail("0xorgA", 1).entries[0].contributorName).toBe("Alice");

    addDisclosure({ orgId: "0xorgA", chainBatchId: 1, granteeWallet: "0xaud", scope: "payroll_batch_total" });
    insertEvidence({ orgId: "0xorgA", module: "payroll", action: "test.a", txHash: "0x1", logIndex: 0 });
    insertEvidence({ orgId: "0xorgB", module: "payroll", action: "test.b", txHash: "0x2", logIndex: 0 });
    expect(countEvidence("0xorgA")).toBe(1);
    expect(listEvidence("0xorgB", {}).map((e) => e.action)).toEqual(["test.b"]);
  });

  it("deduplicates evidence by (tx_hash, log_index)", () => {
    seedOrg("0xorgA", "Org A", "0xaaa");
    const first = insertEvidence({ orgId: "0xorgA", module: "payroll", action: "a", txHash: "0xtx", logIndex: 1 });
    const second = insertEvidence({ orgId: "0xorgA", module: "payroll", action: "a", txHash: "0xtx", logIndex: 1 });
    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(countEvidence("0xorgA")).toBe(1);
  });
});
