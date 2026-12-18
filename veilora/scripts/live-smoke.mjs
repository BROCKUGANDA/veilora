#!/usr/bin/env node
/* Live-mode HTTP smoke test. Usage: node scripts/live-smoke.mjs [baseUrl]
   Checks health, SIWE nonce issuance, unauthenticated denial and page availability. */
const base = (process.argv[2] || process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const checks = [];
let failed = 0;

function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function req(path, init) {
  const res = await fetch(`${base}${path}`, init);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, body, text };
}

const addr = "0x0000000000000000000000000000000000000001";

try {
  const health = await req("/api/v1/health");
  record("GET /api/v1/health returns 200", health.status === 200, `status ${health.status}`);
  record("health.ok is true", health.body?.data?.ok === true, JSON.stringify(health.body?.data ?? health.body));
  const dbHealth = health.body?.data?.db;
  record("health.db is ok", dbHealth === "ok" || dbHealth?.status === "ok", `db=${JSON.stringify(dbHealth)}`);

  const session = await req("/api/auth/session");
  record("GET /api/auth/session returns wallet=null without cookie", session.status === 200 && session.body?.data?.wallet === null, `status ${session.status}`);

  const unauth = await req("/api/v1/payroll/batches");
  record("unauthenticated /api/v1/payroll/batches is 401", unauth.status === 401 && unauth.body?.error?.code === "unauthenticated", `status ${unauth.status} code=${unauth.body?.error?.code}`);

  const badNonce = await req("/api/auth/nonce?address=not-an-address");
  record("invalid address nonce is 422", badNonce.status === 422 && badNonce.body?.error?.code === "validation_error", `status ${badNonce.status}`);

  const nonce = await req(`/api/auth/nonce?address=${addr}`);
  const okNonce = nonce.status === 200 && typeof nonce.body?.data?.message === "string" && nonce.body.data.message.includes("Nonce:");
  record("valid address returns a SIWE message", okNonce, `status ${nonce.status}`);

  const verifyBad = await req("/api/auth/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "garbage", signature: "0x1234" }),
  });
  record("malformed SIWE verify is rejected (4xx)", verifyBad.status >= 400 && verifyBad.status < 500, `status ${verifyBad.status}`);

  const livePage = await req("/live");
  record("GET /live renders the live shell", livePage.status === 200 && livePage.text.includes("VEILORA"), `status ${livePage.status}`);

  const landing = await req("/");
  record("GET / renders landing", landing.status === 200 && landing.text.includes("VEILORA"), `status ${landing.status}`);
} catch (err) {
  console.error(`Smoke run failed to reach ${base}: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}

console.log(`\n${checks.filter((c) => c.ok).length}/${checks.length} checks passed.`);
process.exit(failed === 0 ? 0 : 1);
