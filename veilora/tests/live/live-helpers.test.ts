import { describe, expect, it } from "vitest";
import { labelHash, usdToUnits, formatUnitsUsd, isValidAddress, decodeLabel, shortHex, contractAddress } from "../../lib/live/chain";
import { DEPLOYMENT } from "../../lib/chain/deployment";

describe("live chain helpers", () => {
  it("derives deterministic bytes32 labels", () => {
    const a = labelHash("December 2026 payroll");
    const b = labelHash("December 2026 payroll");
    expect(a).toBe(b);
    expect(a).toMatch(/^0x[0-9a-f]{64}$/);
    expect(labelHash("December 2026 payroll", "salt")).not.toBe(a);
  });

  it("converts USD to 2-decimal vcUSD units and back", () => {
    expect(usdToUnits(123.45)).toBe(12345n);
    expect(usdToUnits(0.1 + 0.2)).toBe(30n);
    expect(formatUnitsUsd(12345n, 2)).toBe("$123.45");
    expect(formatUnitsUsd(null)).toBe("—");
  });

  it("validates and decodes hex helpers", () => {
    expect(isValidAddress("0x0000000000000000000000000000000000000001")).toBe(true);
    expect(isValidAddress("0x123")).toBe(false);
    expect(decodeLabel(null)).toBe("—");
    expect(decodeLabel(`0x${"0".repeat(64)}`)).toBe("—");
    expect(shortHex("0x1234567890abcdef", 6, 4)).toBe("0x1234…cdef");
  });

  it("resolves every deployed contract from the manifest and rejects unknown names", () => {
    expect(DEPLOYMENT.status).toBe("deployed");
    expect(Object.keys(DEPLOYMENT.contracts).length).toBe(10);
    expect(contractAddress("VeilPayrollManager")).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(() => contractAddress("MissingContract" as never)).toThrow(/not configured/);
  });
});
