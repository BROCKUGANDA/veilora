import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests, checkDbIntegrity, backupDbTo, checkpointDb, closeDb } from "@/lib/server/db";
import { route, readBody, ApiError } from "@/lib/server/api";
import { isSameOrigin, SECURITY_HEADERS } from "@/lib/server/security";
import { insertOrganization, upsertMember, insertSession, countEvidence, insertEvidence } from "@/lib/server/repo";
import { hashToken, revokeAllSessionsForWallet } from "@/lib/server/auth";
import { resolveAuth } from "@/lib/server/authz";

const WALLET = "0x59c6995E998f97a5a0044966f0945389dc9e86dAe88c7A8412F4603b6B78690d";

function postRequest(url: string, init: { origin?: string; authorization?: string; cookie?: string; body?: string } = {}) {
  const headers = new Headers();
  if (init.origin) headers.set("origin", init.origin);
  if (init.authorization) headers.set("authorization", init.authorization);
  if (init.cookie) headers.set("cookie", init.cookie);
  return new NextRequest(url, { method: "POST", headers, body: init.body ?? JSON.stringify({}) });
}

describe("security headers and CSRF origin checks (Phase 1)", () => {
  it("defines CSP, HSTS and framing protections", () => {
    expect(SECURITY_HEADERS["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(SECURITY_HEADERS["Strict-Transport-Security"]).toContain("max-age=");
    expect(SECURITY_HEADERS["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("allows same-origin and server-to-server mutations, refuses cross-origin cookie mutations", async () => {
    const handler = route(async () => NextResponse.json({ ok: true }));
    const same = await handler(postRequest("http://localhost:3000/api/v1/x", { origin: "http://localhost:3000" }), {});
    expect(same.status).toBe(200);
    const noOrigin = await handler(postRequest("http://localhost:3000/api/v1/x"), {});
    expect(noOrigin.status).toBe(200);
    const cross = await handler(postRequest("http://localhost:3000/api/v1/x", { origin: "https://evil.example" }), {});
    expect(cross.status).toBe(403);
    // Bearer/API-key auth is not ambient cookie auth: exempt from the origin check.
    const bearer = await handler(
      postRequest("http://localhost:3000/api/v1/x", { origin: "https://evil.example", authorization: "Bearer vlk_live_test" }),
      {},
    );
    expect(bearer.status).toBe(200);
    // GET is safe and exempt.
    expect(isSameOrigin({ method: "GET", origin: "https://evil.example", host: "localhost:3000" })).toBe(true);
  });

  it("rejects oversized JSON bodies", async () => {
    const big = JSON.stringify({ blob: "x".repeat(1_100_000) });
    const req = postRequest("http://localhost:3000/api/v1/x", { body: big });
    await expect(readBody(req)).rejects.toMatchObject({ status: 413 });
    await expect(readBody(postRequest("http://localhost:3000/api/v1/x", { body: "{bad json" }))).rejects.toBeInstanceOf(ApiError);
  });
});

describe("tenant isolation through resolveAuth and session revocation", () => {
  beforeEach(() => resetDbForTests(":memory:"));

  it("refuses a session wallet accessing another tenant's organization", () => {
    insertOrganization({ id: "org-a", name: "A", kind: "dao", ownerWallet: WALLET });
    insertOrganization({ id: "org-b", name: "B", kind: "dao", ownerWallet: WALLET });
    upsertMember({ orgId: "org-a", wallet: WALLET, role: "Organization owner" });
    insertSession({ tokenHash: hashToken("tok-1"), wallet: WALLET, expiresAt: new Date(Date.now() + 60_000).toISOString(), activeOrgId: "org-a" });
    const cookie = { cookie: `veilora_session=tok-1` };
    const own = resolveAuth(postRequest("http://localhost:3000/api/v1/x", cookie), "org-a");
    expect(own.orgId).toBe("org-a");
    expect(() => resolveAuth(postRequest("http://localhost:3000/api/v1/x", cookie), "org-b")).toThrowError(/not found/i);
  });

  it("revokes all sessions for a wallet (compromise response)", () => {
    insertSession({ tokenHash: hashToken("tok-2"), wallet: WALLET, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    expect(revokeAllSessionsForWallet(WALLET)).toBeGreaterThan(0);
    expect(() => resolveAuth(postRequest("http://localhost:3000/api/v1/x", { cookie: "veilora_session=tok-2" }), null)).toThrowError(/sign in/i);
  });
});

describe("database integrity, checkpoint and backup (Phase 2)", () => {
  let dir: string;
  beforeEach(() => {
    resetDbForTests(":memory:");
    dir = mkdtempSync(path.join(tmpdir(), "veilora-backup-"));
  });
  afterEach(() => {
    closeDb(); // release file handles before deleting on Windows
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  it("reports integrity ok and writes a restorable backup file", () => {
    insertOrganization({ id: "org-1", name: "One", kind: "dao", ownerWallet: WALLET });
    insertEvidence({ orgId: "org-1", module: "payroll", action: "seed", txHash: "0x1", logIndex: 0 });
    expect(checkDbIntegrity()).toBe("ok");
    checkpointDb();
    const dest = path.join(dir, "backup.db");
    backupDbTo(dest);
    expect(existsSync(dest)).toBe(true);
    const restored = resetDbForTests(dest);
    void restored;
    expect(countEvidence("org-1")).toBe(1);
  });
});
