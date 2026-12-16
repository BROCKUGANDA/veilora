"use client";
/* ============================================================================
   VEILORA fhEVM client bridge — SANDBOX EDITION
   ----------------------------------------------------------------------------
   HONESTY CONTRACT: the production client encrypts confidential inputs with
   the Zama `fhevm` browser SDK (TFHE), interacts with the contracts in
   /contracts on BNB Smart Chain, and receives KMS-signed gateway disclosures.
   NONE of that runs in this sandbox. Everything below is an honest SIMULATION
   of the client choreography:
     • contract registry carries SIM_* placeholder addresses (never real);
     • payload builders produce the exact shape the fhevm SDK would emit,
       tagged simulated=true;
     • "gateway decrypt" is a timed WebCrypto round-trip with the SIM badge.
   No fake transaction hashes, ever — settlement refs use the SIM_ prefix.
   ============================================================================ */

import { encryptValue, simRef } from "./simcrypto";

export interface ContractEntry {
  id: string;
  file: string;
  contract: string;
  purpose: string;
  /** sandbox placeholder — replaced by real addresses only after real deployment */
  sandboxAddress: string;
  encryptedState: string;
  keyFns: string[];
}

export const CONTRACT_REGISTRY: ContractEntry[] = [
  {
    id: "treasury-vault",
    file: "ConfidentialTreasuryVault.sol",
    contract: "ConfidentialTreasuryVault",
    purpose: "Per-asset confidential treasury: encrypted holdings record, encrypted budget ceiling, homomorphic headroom verdict, gateway-disclosed audit.",
    sandboxAddress: "SIM_TREASURY_VAULT_PENDING_DEPLOY",
    encryptedState: "euint64 record · euint64 budget · ebool verdict",
    keyFns: ["deposit(bytes32,bytes)", "withdraw(address,bytes32,bytes)", "setBudgetEncrypted(bytes32,bytes)", "checkBudgetHeadroom()", "requestTreasuryDisclosure()"],
  },
  {
    id: "payroll-settlement",
    file: "ConfidentialPayrollSettlement.sol",
    contract: "ConfidentialPayrollSettlement",
    purpose: "Encrypted batch payroll: per-entry euint64 amounts, homomorphic aggregate (add-chain), encrypted FHE.le budget verdict, sealed payouts.",
    sandboxAddress: "SIM_PAYROLL_SETTLEMENT_PENDING_DEPLOY",
    encryptedState: "euint64[] entries · euint64 total · ebool verdict",
    keyFns: ["commitBatch(...)", "evaluateBudgetPolicy(uint256,bytes32,bytes)", "markApproved(uint256)", "settleBatch(uint256)"],
  },
  {
    id: "sealed-bid-procurement",
    file: "SealedBidProcurement.sol",
    contract: "SealedBidProcurement",
    purpose: "Sealed-bid RFPs: user-encrypted bids, homomorphic arg-min ranking via FHE.le/FHE.select, award without exposing losing bids, time-boxed disclosure.",
    sandboxAddress: "SIM_SEALED_BID_PENDING_DEPLOY",
    encryptedState: "euint64[] bids · euint64 winningAmount · euint64 winningIdx",
    keyFns: ["createRfq(uint64)", "commitBid(uint256,bytes32,bytes)", "evaluateLowestBid(uint256)", "award(uint256)"],
  },
  {
    id: "policy-guard",
    file: "VeilPolicyGuard.sol",
    contract: "VeilPolicyGuard",
    purpose: "On-chain agent mandates: encrypted spend/tx limits, encrypted usage accumulation, homomorphic pre-authorisation (FHE.le on remaining), kill switch.",
    sandboxAddress: "SIM_POLICY_GUARD_PENDING_DEPLOY",
    encryptedState: "euint64 spendLimit · euint64 txLimit · euint64 spent · ebool verdict",
    keyFns: ["registerMandate(...)", "preauthorise(uint256,bytes32,bytes)", "reportUsage(uint256,bytes32,bytes)", "revoke(uint256)"],
  },
  {
    id: "mock-token",
    file: "MockConfidentialERC20.sol",
    contract: "MockConfidentialERC20",
    purpose: "TEST-only confidential ERC-20 stand-in (clamped sealed transfers, module whitelist). Production swaps in Zama's audited ConfidentialERC20.",
    sandboxAddress: "SIM_MOCK_CERC20_PENDING_DEPLOY",
    encryptedState: "mapping(address → euint64) balances",
    keyFns: ["treasuryMint(address,bytes32,bytes)", "transfer(address,bytes32,bytes)", "confidentialTransferFrom(address,address,euint64)"],
  },
];

/* ---------------- payload choreography (simulated) ---------------- */

export interface FhePayload {
  target: string;
  fn: string;
  handle: string;
  inputProof: string;
  algo: string;
  simulated: true;
}

/** What the fhevm SDK's createEncryptedInput(...).add64(v).encrypt() would
    emit — shape-identical, cryptographically an AES-GCM stand-in. */
export async function simulateClientEncrypt(contractId: string, fn: string, valueUsdCents: number): Promise<FhePayload> {
  const entry = CONTRACT_REGISTRY.find((c) => c.id === contractId);
  const enc = await encryptValue(String(valueUsdCents));
  return {
    target: entry?.sandboxAddress ?? "SIM_UNKNOWN",
    fn,
    handle: enc.ciphertextHex.slice(0, 66),
    inputProof: `proof_${enc.ivHex.slice(0, 24)}`,
    algo: enc.algo,
    simulated: true,
  };
}

/** Simulated gateway round-trip: request → KMS-signed fulfillment → verdict.
    Timed with WebCrypto work so the UI can show honest latency, badged SIM. */
export async function simulateGatewayDecrypt(handle: string): Promise<{ handle: string; latencyMs: number; simulated: true }> {
  const t0 = performance.now();
  await encryptValue(`gateway:${handle}`); // stand-in round-trip work
  return { handle, latencyMs: Math.round(performance.now() - t0), simulated: true };
}

/** Settlement reference for a simulated contract call. Deterministic, SIM_-prefixed. */
export function simCallRef(contractId: string, fn: string, nonce: string): string {
  return simRef(`${contractId}:${fn}:${nonce}`);
}
