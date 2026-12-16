import type {
  Member, TreasuryAsset, Budget, PolicyRule, PayrollContributor, PayrollBatch,
  PayrollEntry, GrantProgram, ProcurementRequest, Vendor, Agent, ApprovalRequest,
  AuditEvent, Notif, ApiKey, Webhook, DisclosureGrant, Role, FinancialOperation,
} from "./types";
import { simRef } from "./simcrypto";

/* Deterministic demo wallet addresses (explicitly simulated — this sandbox
   never represents them as real on-chain identities). */
export function fakeAddr(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  let out = "0x";
  for (let i = 0; i < 5; i++) {
    h = Math.imul(h ^ (i + 0x9e37), 0x85ebca6b) >>> 0;
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, 42);
}

const T = (iso: string) => iso;

export const ORG = {
  id: "org-1",
  name: "Azimara Labs",
  legalName: "Azimara Labs DAO LLC",
  type: "Web3 protocol organization",
  parent: "AI Azimara",
  network: "BNB Smart Chain Testnet",
  chainId: 97,
  rpc: "https://data-seed-prebsc-1-s1.binance.org:8545 (simulated endpoint)",
  createdAt: T("2026-11-02T09:00:00Z"),
  status: "active" as const,
  mfaEnabled: true,
  sessionTimeoutMin: 30,
  paused: false,
};

export const MEMBERS: Member[] = [
  { id: "m1", name: "Elena Marsh", email: "elena@azimara.io", role: "Organization owner", wallet: fakeAddr("elena"), status: "active", joinedAt: T("2026-11-02T09:00:00Z") },
  { id: "m2", name: "Marcus Chen", email: "marcus@azimara.io", role: "Financial controller", wallet: fakeAddr("marcus"), status: "active", joinedAt: T("2026-11-03T10:12:00Z") },
  { id: "m3", name: "Priya Nair", email: "priya@azimara.io", role: "Payroll administrator", wallet: fakeAddr("priya"), status: "active", joinedAt: T("2026-11-04T08:40:00Z") },
  { id: "m4", name: "Sofia Alvarez", email: "sofia@azimara.io", role: "Approver", wallet: fakeAddr("sofia"), status: "active", joinedAt: T("2026-11-05T14:05:00Z") },
  { id: "m5", name: "Jonas Weber", email: "jonas@azimara.io", role: "Approver", wallet: fakeAddr("jonas"), status: "active", joinedAt: T("2026-11-05T14:06:00Z") },
  { id: "m6", name: "Tunde Adeyemi", email: "tunde@azimara.io", role: "Contributor", wallet: fakeAddr("tunde"), status: "active", joinedAt: T("2026-11-06T11:30:00Z") },
  { id: "m7", name: "Hana Kim", email: "hana@azimara.io", role: "Auditor", wallet: fakeAddr("hana"), status: "active", joinedAt: T("2026-11-08T09:15:00Z") },
  { id: "m8", name: "Vera Lindqvist", email: "vera@external-verify.io", role: "External verifier", wallet: fakeAddr("vera"), status: "active", joinedAt: T("2026-11-20T16:00:00Z") },
  { id: "m9", name: "Atlas-1 (autonomous)", email: "atlas-1@agents.azimara.io", role: "AI agent", wallet: fakeAddr("atlas"), status: "active", joinedAt: T("2026-12-01T08:00:00Z") },
  { id: "m10", name: "Rafael Duarte", email: "rafael@azimara.io", role: "Emergency security administrator", wallet: fakeAddr("rafael"), status: "active", joinedAt: T("2026-11-02T09:30:00Z") },
];

export const CURRENT_USER_ID = "m1";

export const ASSETS: TreasuryAsset[] = [
  { id: "a1", symbol: "BNB", name: "BNB", chain: "BNB Smart Chain", classification: "ENCRYPTED", publicBalance: 128.42, encRef: "enc_tr_9f2c41", usdReference: 76560 },
  { id: "a2", symbol: "USDT", name: "Tether USD", chain: "BNB Smart Chain", classification: "ENCRYPTED", publicBalance: 42180, encRef: "enc_tr_3ab80d", usdReference: 42180 },
  { id: "a3", symbol: "tZAMA", name: "Zama test token (fhEVM)", chain: "BNB Smart Chain testnet", classification: "ENCRYPTED", publicBalance: 0, encRef: "enc_tr_77e1f5", usdReference: 0 },
];

export const BUDGETS: Budget[] = [
  { id: "b1", name: "Monthly compensation", period: "December 2026", amountUsd: 80000, spentUsd: 0, policyVersion: "comp-v3.2", classification: "ENCRYPTED" },
  { id: "b2", name: "Grant disbursements", period: "Q4 2026", amountUsd: 120000, spentUsd: 18500, policyVersion: "grant-v1.4", classification: "ENCRYPTED" },
  { id: "b3", name: "Infrastructure & tooling", period: "December 2026", amountUsd: 9500, spentUsd: 4180, policyVersion: "infra-v2.0", classification: "ENCRYPTED" },
];

export const POLICIES: PolicyRule[] = [
  { id: "p1", name: "Compensation budget ceiling", description: "Encrypted payroll batch total must not exceed the encrypted monthly budget.", expression: "FHE.le(FHE.sum(entries), budget)", version: "comp-v3.2", active: true, module: "payroll" },
  { id: "p2", name: "Per-contributor cap", description: "No individual encrypted compensation may exceed the configured cap reference.", expression: "FHE.le(entry, cap)", version: "comp-v3.2", active: true, module: "payroll" },
  { id: "p3", name: "Treasury transfer threshold", description: "Transfers above the threshold reference require 2-of-2 officer approval.", expression: "FHE.ge(amount, threshold) → approvalRequired", version: "tr-v1.7", active: true, module: "treasury" },
  { id: "p4", name: "Grant milestone gating", description: "Disbursement only when encrypted milestone completion predicate is satisfied.", expression: "FHE.ge(milestoneProgress, 1) → allowDisburse", version: "grant-v1.4", active: true, module: "grants" },
  { id: "p5", name: "Agent mandate limits", description: "Agent-initiated operations are compared against the encrypted mandate envelope.", expression: "FHE.le(amount, mandate.limit) ∧ caps.enabled", version: "agent-v1.1", active: true, module: "agents" },
  { id: "p6", name: "Legacy flat approval (retired)", description: "Superseded by comp-v3.2. Kept for evidence lineage; never selected for new operations.", expression: "sum ≤ budget (plaintext)", version: "comp-v2.0", active: false, module: "payroll" },
];

/* ---- Payroll: the spec's 24-contributor / $80,000 flagship scenario ---- */
const CONTRIBUTOR_SEED: [string, string, number][] = [
  ["Amara Okafor", "Engineering", 3200], ["Dmitri Volkov", "Engineering", 2800],
  ["Yuki Tanaka", "Design", 3600], ["Leila Haddad", "Engineering", 2500],
  ["Samuel Osei", "Research", 3400], ["Ingrid Larsen", "Operations", 2900],
  ["Rohan Mehta", "Engineering", 3800], ["Camille Dubois", "Community", 2400],
  ["Diego Fernández", "Engineering", 3300], ["Mei-Ling Wu", "Research", 2700],
  ["Kwame Mensah", "Engineering", 3100], ["Anastasia Petrova", "Design", 3900],
  ["Tomás Silva", "Operations", 2300], ["Freya Johansson", "Engineering", 3500],
  ["Omar Farouk", "Security", 2800], ["Isabella Ricci", "Engineering", 3700],
  ["Chen Wei", "Community", 2600], ["Nadia Rahman", "Research", 3400],
  ["Lucas Moreau", "Design", 2900], ["Zainab Al-Rashid", "Engineering", 3200],
  ["Ethan Brooks", "Operations", 3000], ["Katarzyna Nowak", "Engineering", 3600],
  ["Josip Kovač", "Infrastructure", 2500], ["Aisha Bello", "Security", 3300],
];

export const CONTRIBUTORS: PayrollContributor[] = CONTRIBUTOR_SEED.map(([name, team, comp], i) => ({
  id: `c${String(i + 1).padStart(2, "0")}`,
  name, team,
  wallet: fakeAddr("contrib-" + name),
  compUsd: comp,
  encRef: `enc_comp_${(i + 1).toString(16).padStart(2, "0")}${(i * 7 + 3).toString(16)}`,
  active: true,
}));

export const ENTRIES: PayrollEntry[] = CONTRIBUTORS.map((c) => ({
  id: `pe_${c.id}`,
  contributorId: c.id,
  contributorName: c.name,
  team: c.team,
  amountUsd: c.compUsd,
  encRef: "— not yet encrypted —",
}));

export const BATCHES: PayrollBatch[] = [
  {
    id: "pb_nov_2026",
    period: "November 2026",
    state: "SETTLED",
    entries: CONTRIBUTORS.slice(0, 24).map((c) => ({
      id: `pe_n_${c.id}`, contributorId: c.id, contributorName: c.name, team: c.team,
      amountUsd: c.compUsd, encRef: `enc_88${c.id.slice(1)}`,
    })),
    budgetCheck: { rule: "Monthly compensation budget ceiling", expression: "FHE.le(FHE.sum(entries), budget)", passed: true, simulated: true, detail: "Encrypted aggregate ≤ encrypted budget. Satisfied." },
    limitCheck: { rule: "Per-contributor compensation cap", expression: "FHE.le(max(entries), cap)", passed: true, simulated: true, detail: "All 24 encrypted entries within cap reference." },
    approvalIds: ["apr_nov"],
    txRef: simRef("nov-settlement"),
    evidence: [
      { label: "Settlement reference", value: simRef("nov-settlement"), kind: "hash", simulated: true },
      { label: "Policy version pinned", value: "comp-v3.2", kind: "policy", simulated: false },
      { label: "Approvals", value: "2-of-2 (S. Alvarez, J. Weber)", kind: "approval", simulated: false },
      { label: "Idempotency key", value: "idem_9f31c2a8774b", kind: "idempotency", simulated: false },
      { label: "Settled at", value: T("2026-12-01T13:04:00Z"), kind: "timestamp", simulated: false },
    ],
    idempotencyKey: "idem_9f31c2a8774b",
    policyVersion: "comp-v3.2",
    createdAt: T("2026-11-25T09:00:00Z"),
    history: [
      { at: T("2026-11-25T09:00:00Z"), state: "DRAFT", note: "Batch created by P. Nair" },
      { at: T("2026-11-25T09:02:00Z"), state: "VALIDATING", note: "24 entries validated, 0 duplicates" },
      { at: T("2026-11-25T09:04:00Z"), state: "ENCRYPTING", note: "24 confidential inputs encrypted client-side" },
      { at: T("2026-11-25T09:06:00Z"), state: "READY_FOR_APPROVAL", note: "Encrypted budget checks satisfied" },
      { at: T("2026-11-26T10:00:00Z"), state: "PENDING_APPROVAL", note: "Approval request APR-1052 opened" },
      { at: T("2026-11-27T11:12:00Z"), state: "APPROVED", note: "2-of-2 officer approvals collected" },
      { at: T("2026-12-01T12:58:00Z"), state: "SUBMITTED", note: "Settlement transaction submitted" },
      { at: T("2026-12-01T13:02:00Z"), state: "CONFIRMED", note: "Canonical confirmation received" },
      { at: T("2026-12-01T13:04:00Z"), state: "SETTLED", note: "Settlement reconciled; evidence sealed" },
    ],
  },
  {
    id: "pb_dec_2026",
    period: "December 2026",
    state: "DRAFT",
    entries: ENTRIES,
    approvalIds: [],
    evidence: [],
    idempotencyKey: "idem_1a35ea724c9d",
    policyVersion: "comp-v3.2",
    createdAt: T("2026-12-14T08:30:00Z"),
    history: [{ at: T("2026-12-14T08:30:00Z"), state: "DRAFT", note: "Batch created from contributor directory (24 contributors)" }],
  },
];

export const GRANT_PROGRAMS: GrantProgram[] = [
  {
    id: "gp1",
    name: "Azimara Public Goods Fund",
    description: "Quarterly program funding open-source privacy infrastructure and research. Allocations are encrypted; only aggregates and milestone outcomes are disclosed.",
    totalUsd: 250000,
    eligibility: ["Open-source license (MIT/Apache-2.0)", "Public repository ≥ 6 months", "Privacy or FHE relevance", "No sanctions-listed jurisdictions"],
    createdAt: T("2026-11-15T09:00:00Z"),
    applications: [
      {
        id: "ga1", applicant: "zk-History Collective", title: "Private archival proofs for public ledgers",
        summary: "Compact membership proofs over archival datasets without revealing query patterns.",
        requestedUsd: 40000, status: "review", score: 8.4,
        milestones: [
          { id: "gm1", name: "Specification & API", amountUsd: 14000, status: "locked", dueAt: T("2027-01-31T00:00:00Z") },
          { id: "gm2", name: "Reference implementation", amountUsd: 16000, status: "locked", dueAt: T("2027-03-15T00:00:00Z") },
          { id: "gm3", name: "Audit + v1.0 release", amountUsd: 10000, status: "locked", dueAt: T("2027-04-30T00:00:00Z") },
        ],
      },
      {
        id: "ga2", applicant: "CipherAid NGO", title: "Confidential aid disbursement rails",
        summary: "Encrypted beneficiary allowance distribution for field operations in three regions.",
        requestedUsd: 60000, status: "submitted",
        milestones: [
          { id: "gm4", name: "Pilot cohort onboarding", amountUsd: 20000, status: "locked", dueAt: T("2027-02-15T00:00:00Z") },
          { id: "gm5", name: "Field deployment", amountUsd: 25000, status: "locked", dueAt: T("2027-04-01T00:00:00Z") },
          { id: "gm6", name: "Impact report", amountUsd: 15000, status: "locked", dueAt: T("2027-05-15T00:00:00Z") },
        ],
      },
      {
        id: "ga3", applicant: "OpenFHE Docs Guild", title: "FHE developer education program",
        summary: "Structured curriculum, reference playgrounds and translated documentation for fhEVM.",
        requestedUsd: 18500, status: "approved", score: 9.1,
        allocationEncRef: "enc_alloc_5c22",
        allocatedUsd: 18500,
        milestones: [
          { id: "gm7", name: "Curriculum v1", amountUsd: 6500, status: "disbursed", dueAt: T("2026-12-05T00:00:00Z") },
          { id: "gm8", name: "Playground environment", amountUsd: 7000, status: "ready", dueAt: T("2027-01-20T00:00:00Z") },
          { id: "gm9", name: "Translation pack (5 languages)", amountUsd: 5000, status: "locked", dueAt: T("2027-03-01T00:00:00Z") },
        ],
      },
      {
        id: "ga4", applicant: "Anonymous submission 8841", title: "Sealed-bid auction research",
        summary: "Mechanism design for encrypted second-price auctions on BNB Chain.",
        requestedUsd: 25000, status: "submitted",
        milestones: [],
      },
    ],
  },
];

export const VENDORS: Vendor[] = [
  { id: "v1", name: "Meridian Security Partners", category: "Security audit", registeredAt: T("2026-11-28T10:00:00Z") },
  { id: "v2", name: "BlockShield Audits", category: "Security audit", registeredAt: T("2026-11-29T09:20:00Z") },
  { id: "v3", name: "Halcyon Risk Advisory", category: "Security audit", registeredAt: T("2026-12-01T15:45:00Z") },
];

export const RFQS: ProcurementRequest[] = [
  {
    id: "rfq1",
    title: "Q1 2027 smart-contract audit — VeilPayrollManager",
    description: "Fixed-scope security review of the payroll settlement contracts ahead of the January release. Sealed commercial offers; evaluation against published criteria; only the award and disclosed amount become public.",
    status: "open",
    closesAt: T("2026-12-22T23:59:00Z"),
    criteria: ["Fixed price within budget envelope", "Relevant FHE/fhEVM experience", "Team seniority & availability", "Report turnaround ≤ 4 weeks"],
    evaluators: ["m1", "m2"],
    bids: [
      { id: "sb1", vendorId: "v1", vendorName: "Meridian Security Partners", encRef: "enc_bid_41a9", amountUsd: 46000, submittedAt: T("2026-12-12T14:22:00Z"), valid: true },
      { id: "sb2", vendorId: "v2", vendorName: "BlockShield Audits", encRef: "enc_bid_8e03", amountUsd: 39000, submittedAt: T("2026-12-13T09:47:00Z"), valid: true },
      { id: "sb3", vendorId: "v3", vendorName: "Halcyon Risk Advisory", encRef: "enc_bid_c751", amountUsd: 52000, submittedAt: T("2026-12-15T18:03:00Z"), valid: true },
    ],
  },
];

export const AGENTS: Agent[] = [
  {
    id: "ag1",
    name: "Treasury Rebalancer v2",
    purpose: "Keeps operational float within policy by proposing treasury conversions when encrypted thresholds are crossed.",
    mandate: ["treasury.rebalance", "treasury.convert"],
    capabilities: ["read-encrypted-aggregates", "propose-operation", "execute-within-limit"],
    spendLimitUsd: 20000, spentUsd: 8250, txLimitUsd: 2500,
    requiresHumanApproval: true,
    status: "active",
    expiresAt: T("2027-03-31T00:00:00Z"),
    executions: [
      { id: "ae1", action: "treasury.convert", detail: "USDT→BNB 2,500 within mandate; policy check satisfied; executed after human approval.", state: "executed", at: T("2026-12-09T11:20:00Z"), txRef: simRef("ag1-convert") },
      { id: "ae2", action: "treasury.rebalance", detail: "Proposal above transaction limit (3,100 > 2,500) — rejected by mandate bound.", state: "rejected", at: T("2026-12-11T16:40:00Z") },
      { id: "ae3", action: "treasury.convert", detail: "Awaiting 2-of-2 officer approval (human gate).", state: "awaiting_approval", at: T("2026-12-15T10:05:00Z") },
    ],
  },
  {
    id: "ag2",
    name: "Payroll Preparer",
    purpose: "Drafts monthly payroll batches from the contributor directory and prepares encrypted inputs; can never execute or decrypt.",
    mandate: ["payroll.draft", "payroll.encrypt"],
    capabilities: ["read-directory", "create-draft-batch", "encrypt-inputs"],
    spendLimitUsd: 0, spentUsd: 0, txLimitUsd: 0,
    requiresHumanApproval: false,
    status: "active",
    expiresAt: T("2027-06-30T00:00:00Z"),
    executions: [
      { id: "ae4", action: "payroll.draft", detail: "December 2026 batch drafted with 24 encrypted-ready entries.", state: "executed", at: T("2026-12-14T08:30:00Z") },
    ],
  },
];

export const APPROVALS: ApprovalRequest[] = [
  {
    id: "apr_1053",
    module: "agents",
    title: "Agent treasury conversion — 2,400 USDT → BNB",
    context: "Atlas/Treasury Rebalancer v2 prepared a conversion within mandate. Human approval gate triggered.",
    requestedBy: "Atlas-1 (autonomous)",
    requiredCount: 2,
    decisions: [],
    status: "pending",
    expiresAt: T("2026-12-19T18:00:00Z"),
    opId: "op_ag1_1053",
    createdAt: T("2026-12-15T10:05:00Z"),
  },
  {
    id: "apr_1054",
    module: "grants",
    title: "Grant milestone disbursement — OpenFHE Docs Guild",
    context: "Milestone 'Playground environment' marked ready; disbursement of 7,000 USDT requires officer approval.",
    requestedBy: "Marcus Chen (Financial controller)",
    requiredCount: 2,
    decisions: [
      { memberId: "m4", name: "Sofia Alvarez", role: "Approver", decision: "approved", at: T("2026-12-15T14:30:00Z") },
    ],
    status: "pending",
    expiresAt: T("2026-12-20T12:00:00Z"),
    opId: "op_gm8",
    createdAt: T("2026-12-15T12:00:00Z"),
  },
  {
    id: "apr_nov",
    module: "payroll",
    title: "November 2026 payroll settlement — 24 contributors",
    context: "Encrypted batch total satisfied policy comp-v3.2. Officer approval required for execution.",
    requestedBy: "Priya Nair (Payroll administrator)",
    requiredCount: 2,
    decisions: [
      { memberId: "m4", name: "Sofia Alvarez", role: "Approver", decision: "approved", at: T("2026-11-26T15:04:00Z") },
      { memberId: "m5", name: "Jonas Weber", role: "Approver", decision: "approved", at: T("2026-11-27T11:12:00Z") },
    ],
    status: "approved",
    expiresAt: T("2026-12-01T00:00:00Z"),
    opId: "pb_nov_2026",
    createdAt: T("2026-11-26T10:00:00Z"),
  },
];

export const OPERATIONS: FinancialOperation[] = [
  { id: "op_gm7", module: "grants", title: "Milestone disbursement — Curriculum v1 (OpenFHE Docs Guild)", encRef: "enc_op_6d21", amountUsd: 6500, state: "SETTLED", policyVersion: "grant-v1.4", idempotencyKey: "idem_c4180a2b", txRef: simRef("gm7"), createdAt: T("2026-12-05T09:10:00Z"), updatedAt: T("2026-12-05T09:16:00Z") },
  { id: "op_tr_101", module: "treasury", title: "Operational float conversion", encRef: "enc_op_a19f", amountUsd: 2500, state: "SETTLED", policyVersion: "tr-v1.7", idempotencyKey: "idem_77b9e2d1", txRef: simRef("tr101"), createdAt: T("2026-12-09T11:20:00Z"), updatedAt: T("2026-12-09T11:24:00Z") },
  { id: "op_ag1_1053", module: "agents", title: "Agent conversion — awaiting approval", encRef: "enc_op_5b0c", amountUsd: 2400, state: "PENDING_APPROVAL", policyVersion: "agent-v1.1", idempotencyKey: "idem_0d63aa91", createdAt: T("2026-12-15T10:05:00Z"), updatedAt: T("2026-12-15T10:05:00Z") },
];

export const AUDIT: AuditEvent[] = [
  { id: "au1", at: T("2026-12-15T12:00:00Z"), module: "grants", actor: "Marcus Chen", action: "approval.requested", detail: "Milestone disbursement 7,000 USDT (gm8) submitted for 2-of-2 approval.", classification: "PUBLIC", ref: "apr_1054" },
  { id: "au2", at: T("2026-12-15T10:05:00Z"), module: "agents", actor: "Atlas-1", action: "policy_evaluation", detail: "Mandate bound evaluated (encrypted): within spend limit; human gate triggered.", classification: "ENCRYPTED", ref: "apr_1053" },
  { id: "au3", at: T("2026-12-14T08:30:00Z"), module: "payroll", actor: "Atlas-1 (Payroll Preparer)", action: "batch.created", detail: "December 2026 batch drafted — 24 entries, individual amounts remain confidential.", classification: "ENCRYPTED", ref: "pb_dec_2026" },
  { id: "au4", at: T("2026-12-11T16:40:00Z"), module: "agents", actor: "Policy engine", action: "mandate.violation", detail: "Rebalancer proposal 3,100 exceeded transaction limit reference 2,500 — rejected and logged.", classification: "PUBLIC" },
  { id: "au5", at: T("2026-12-09T11:24:00Z"), module: "treasury", actor: "Elena Marsh", action: "operation.settled", detail: "Operational float conversion settled and reconciled.", classification: "PUBLIC", ref: simRef("tr101") },
  { id: "au6", at: T("2026-12-08T09:00:00Z"), module: "security", actor: "Hana Kim (Auditor)", action: "disclosure.granted", detail: "Aggregate payroll statistics disclosure (no individual values) until 2026-12-31.", classification: "RESTRICTED", ref: "dg1" },
  { id: "au7", at: T("2026-12-05T09:16:00Z"), module: "grants", actor: "Sofia Alvarez", action: "operation.settled", detail: "Milestone disbursement settled (gm7).", classification: "PUBLIC", ref: simRef("gm7") },
  { id: "au8", at: T("2026-12-02T10:11:00Z"), module: "security", actor: "System", action: "decryption.denied", detail: "Contributor role attempted encrypted-directory access — denied by access control.", classification: "RESTRICTED" },
  { id: "au9", at: T("2026-12-01T13:04:00Z"), module: "payroll", actor: "Priya Nair", action: "payroll.settled", detail: "November batch settled; evidence sealed with 2-of-2 approvals.", classification: "ENCRYPTED", ref: simRef("nov-settlement") },
  { id: "au10", at: T("2026-11-28T10:00:00Z"), module: "procurement", actor: "Marcus Chen", action: "rfq.published", detail: "Audit services RFQ published; sealed offers accepted until Dec 22.", classification: "PUBLIC", ref: "rfq1" },
];

export const NOTIFS: Notif[] = [
  { id: "n1", at: T("2026-12-15T12:00:00Z"), title: "Approval requested", body: "Grant milestone disbursement (gm8) awaits your decision — 2-of-2.", kind: "info", read: false },
  { id: "n2", at: T("2026-12-15T10:05:00Z"), title: "Agent gate triggered", body: "Treasury Rebalancer v2 requires human approval for a 2,400 USDT conversion.", kind: "warning", read: false },
  { id: "n3", at: T("2026-12-14T08:30:00Z"), title: "Payroll draft ready", body: "December batch drafted with 24 contributors — amounts not yet encrypted.", kind: "info", read: false },
  { id: "n4", at: T("2026-12-11T16:40:00Z"), title: "Mandate bound enforced", body: "Agent proposal rejected — above transaction limit reference.", kind: "critical", read: true },
  { id: "n5", at: T("2026-12-01T13:04:00Z"), title: "Payroll settled", body: "November batch completed with sealed evidence.", kind: "success", read: true },
];

export const API_KEYS: ApiKey[] = [
  { id: "k1", label: "Production integration (design target)", masked: "vlk_live_••••••••••••8c41", createdAt: T("2026-11-20T10:00:00Z"), lastUsed: T("2026-12-15T08:12:00Z"), scopes: ["payroll:read", "payroll:write", "treasury:read"], status: "active" },
  { id: "k2", label: "CI sandbox", masked: "vlk_test_••••••••••••3f9d", createdAt: T("2026-12-01T12:00:00Z"), scopes: ["sandbox:all"], status: "active" },
];

export const WEBHOOKS: Webhook[] = [
  {
    id: "wh1", url: "https://ops.azimara.io/hooks/veilora", events: ["payroll.batch.settled", "approval.decided", "agent.execution"], status: "active",
    secretMasked: "whsec_••••••••••••e21c",
    deliveries: [
      { id: "wd1", at: T("2026-12-01T13:04:30Z"), event: "payroll.batch.settled", code: 200, ms: 182 },
      { id: "wd2", at: T("2026-12-09T11:24:10Z"), event: "agent.execution", code: 200, ms: 143 },
      { id: "wd3", at: T("2026-12-12T07:55:00Z"), event: "approval.decided", code: 500, ms: 2100 },
    ],
  },
];

export const DISCLOSURES: DisclosureGrant[] = [
  { id: "dg1", scope: "Aggregate payroll statistics (counts + totals only, no individual values)", grantedTo: "Hana Kim (Auditor)", grantedBy: "Elena Marsh (Organization owner)", createdAt: T("2026-12-08T09:00:00Z"), expiresAt: T("2026-12-31T23:59:00Z"), status: "active", note: "Read-only aggregate evidence for year-end audit." },
];

export const ROLE_PERMISSIONS: { role: Role; permissions: string[] }[] = [
  { role: "Organization owner", permissions: ["org.admin", "roles.manage", "treasury.configure", "payroll.configure", "grants.configure", "procurement.configure", "agents.manage", "approvals.decide", "disclosure.grant", "audit.read", "emergency.pause"] },
  { role: "Financial controller", permissions: ["treasury.configure", "treasury.operate", "payroll.configure", "grants.configure", "procurement.evaluate", "approvals.decide", "audit.read", "disclosure.request"] },
  { role: "Payroll administrator", permissions: ["payroll.operate", "payroll.import", "approvals.request", "evidence.read"] },
  { role: "Approver", permissions: ["approvals.decide", "evidence.read"] },
  { role: "Contributor", permissions: ["self.payment.status"] },
  { role: "Auditor", permissions: ["audit.read", "evidence.read", "disclosure.aggregate"] },
  { role: "External verifier", permissions: ["evidence.verify", "disclosure.specific"] },
  { role: "AI agent", permissions: ["mandate.execute", "operation.propose"] },
  { role: "Emergency security administrator", permissions: ["emergency.pause", "credentials.rotate", "audit.read"] },
];
