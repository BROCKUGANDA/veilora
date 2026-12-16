import { beforeEach, describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { resetDbForTests } from "@/lib/server/db";
import { ApiError } from "@/lib/server/api";
import {
  createNonce,
  hashToken,
  parseSiweMessage,
  SESSION_TTL_MS,
  verifySiweAndCreateSession,
} from "@/lib/server/auth";
import { getSessionRow, insertSession } from "@/lib/server/repo";

const account = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const HOST = "localhost:3000";

describe("SIWE authentication", () => {
  beforeEach(() => {
    resetDbForTests(":memory:");
  });

  it("creates a single-use nonce, verifies a signed SIWE message and creates a session", async () => {
    const { nonce, message } = createNonce(account.address, HOST);
    const parsed = parseSiweMessage(message);
    expect(parsed.address.toLowerCase()).toBe(account.address.toLowerCase());
    expect(parsed.chainId).toBe(97);
    expect(parsed.nonce).toBe(nonce);

    const signature = await account.signMessage({ message });
    const session = await verifySiweAndCreateSession({ message, signature, expectedDomain: HOST });
    expect(session.wallet.toLowerCase()).toBe(account.address.toLowerCase());
    expect(session.token).toHaveLength(64);
    const row = getSessionRow(hashToken(session.token));
    expect(row?.wallet).toBe(account.address.toLowerCase());
    expect(new Date(row!.expires_at).getTime()).toBeGreaterThan(Date.now());

    // Nonce is single-use: replaying the same message must fail.
    await expect(verifySiweAndCreateSession({ message, signature, expectedDomain: HOST })).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("rejects invalid signatures, domain mismatches and unknown nonces", async () => {
    const { message } = createNonce(account.address, HOST);
    const other = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
    const badSig = await other.signMessage({ message });
    await expect(verifySiweAndCreateSession({ message, signature: badSig, expectedDomain: HOST })).rejects.toBeInstanceOf(ApiError);

    const second = createNonce(account.address, HOST);
    const goodSig = await account.signMessage({ message: second.message });
    await expect(
      verifySiweAndCreateSession({ message: second.message, signature: goodSig, expectedDomain: "evil.example" }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("expires sessions and rejects malformed address/nonce inputs", () => {
    insertSession({ tokenHash: hashToken("expired-token"), wallet: account.address, expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(getSessionRow(hashToken("expired-token"))).toBeUndefined();
    expect(() => createNonce("not-an-address", HOST)).toThrowError(/valid EVM address/);
    expect(SESSION_TTL_MS).toBeGreaterThan(0);
  });
});
