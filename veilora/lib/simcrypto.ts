/* ============================================================================
   VEILORA cryptographic layer — SANDBOX SIMULATION
   ----------------------------------------------------------------------------
   HONESTY CONTRACT (enforced project-wide, see /ledger):
   1. Nothing in this file is homomorphic encryption. The production target is
      Zama fhEVM (TFHE) client encryption + encrypted smart-contract state on
      BNB Smart Chain. That integration is NOT implemented in this sandbox.
   2. This module uses the browser WebCrypto API (AES-256-GCM) to demonstrate
      the *operational choreography* in SANDBOX mode: client-side encryption
      before storage, key-scoped authorized decryption, disclosure grants and
      denial states. The separate LIVE mode (/live) uses the real Zama SDK
      (@zama-fhe/sdk 3.9.2) against the fhEVM contracts in /contracts.
   3. Every value produced here is tagged simulated=true and every UI surface
      renders a SIMULATION badge next to it. We never render a fake value as
      if it were an on-chain artifact, and we never mint fake transaction
      hashes: settlement references use the SIM_ prefix.
   ============================================================================ */

export const SIMULATION_NOTICE =
  "Sandbox simulation — AES-256-GCM via WebCrypto, NOT homomorphic. Production path: Zama fhEVM client SDK + fhEVM contracts on BNB Smart Chain testnet.";

export interface EncryptedValue {
  encRef: string;
  ciphertextHex: string;
  ivHex: string;
  algo: string;
  simulated: true;
}

let sessionKey: CryptoKey | null = null;

async function key(): Promise<CryptoKey> {
  if (!sessionKey) {
    sessionKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  }
  return sessionKey;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Client-side encryption of a confidential input (simulated FHE input flow). */
export async function encryptValue(plaintext: string): Promise<EncryptedValue> {
  const k = await key();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(plaintext);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, data);
  return {
    encRef: `enc_${randomHex(6)}`,
    ciphertextHex: toHex(ct),
    ivHex: toHex(iv.buffer as ArrayBuffer),
    algo: "AES-256-GCM (WebCrypto) — SIMULATION, not FHE",
    simulated: true,
  };
}

/** Authorized in-session decryption (models the permitted-decryption flow). */
export async function decryptValue(v: EncryptedValue): Promise<string> {
  const k = await key();
  const iv = new Uint8Array(v.ivHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
  const ct = new Uint8Array(v.ciphertextHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, k, ct);
  return new TextDecoder().decode(pt);
}

/** Deterministic pseudo fingerprint for simulated computation references.
    ALWAYS carries the SIM_ prefix so it can never be mistaken for a real
    transaction hash. Deterministic by design: identical context → identical
    reference, so server and client render exactly the same value (no
    hydration mismatch), and evidence stays stable across reloads. */
export function simRef(context: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < context.length; i++) {
    h1 = Math.imul(h1 ^ context.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + context.charCodeAt(i) * (i + 7), 0x85ebca6b) >>> 0;
  }
  const hex = (h1.toString(16) + h2.toString(16)).slice(0, 24).padEnd(24, "0");
  return `SIM_0x${hex}`;
}

/** Runtime-only idempotency keys (never used during SSR rendering). */
export function idempotencyKey(): string {
  return `idem_${randomHex(12)}`;
}

/** The encrypted operations VEILORA policies use in production (Zama fhEVM
    TFHE library). Listed here for the policy evaluator UI, with the explicit
    constraint that this sandbox only *simulates* their evaluation. */
export const FHE_OPS = [
  { op: "FHE.add", note: "homomorphic addition of encrypted values" },
  { op: "FHE.sum", note: "aggregate over encrypted lists (add chain)" },
  { op: "FHE.le", note: "encrypted less-or-equal comparison → encrypted bool" },
  { op: "FHE.ge", note: "encrypted greater-or-equal comparison → encrypted bool" },
  { op: "FHE.mul", note: "encrypted multiplication (costly, gas-heavy)" },
  { op: "FHE.select", note: "branchless selection on encrypted predicates" },
  { op: "FHE.eq", note: "encrypted equality test" },
] as const;

import type { PolicyCheckResult } from "./types";

/** Simulated evaluation of an encrypted budget policy. In production this is
    executed by VeilPolicyEngine / VeilPayrollManager as FHE ops over fhEVM
    encrypted state — NOT in JavaScript, NOT in plaintext. */
export function simulateBudgetPolicy(
  batchTotal: number,
  budgetUsd: number,
  perCapLimit: number,
  entries: { amountUsd: number }[]
): PolicyCheckResult[] {
  const overCap = entries.filter((e) => e.amountUsd > perCapLimit);
  return [
    {
      rule: "Monthly compensation budget ceiling",
      expression: "FHE.le(FHE.sum(entries), budget)",
      passed: batchTotal <= budgetUsd,
      simulated: true,
      detail: `Encrypted aggregate compared against encrypted budget (${budgetUsd.toLocaleString()} USD reference).`,
    },
    {
      rule: "Per-contributor compensation cap",
      expression: "FHE.le(max(entries), cap)",
      passed: overCap.length === 0,
      simulated: true,
      detail: overCap.length === 0
        ? `Every encrypted entry ≤ cap (${perCapLimit.toLocaleString()} USD reference).`
        : `${overCap.length} entry(ies) exceed the configured cap reference.`,
    },
  ];
}
