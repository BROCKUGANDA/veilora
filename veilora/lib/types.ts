/* VEILORA shared domain types. Presentation, domain logic and infrastructure
   stay separated: UI components never contain financial execution logic. */

export type Role =
  | "Organization owner"
  | "Financial controller"
  | "Payroll administrator"
  | "Approver"
  | "Contributor"
  | "Auditor"
  | "External verifier"
  | "AI agent"
  | "Emergency security administrator";

export const ALL_ROLES: Role[] = [
  "Organization owner",
  "Financial controller",
  "Payroll administrator",
  "Approver",
  "Contributor",
  "Auditor",
  "External verifier",
  "AI agent",
  "Emergency security administrator",
];

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  wallet: string;
  status: "active" | "invited" | "suspended";
  joinedAt: string;
}

export type Classification = "PUBLIC" | "ENCRYPTED" | "RESTRICTED" | "SIMULATED";

export interface TreasuryAsset {
  id: string;
  symbol: string;
  name: string;
  chain: string;
  classification: Classification;
  /** publicly observable on-chain balance (metadata remains public) */
  publicBalance: number;
  /** reference to the encrypted treasury record — never rendered as plaintext */
  encRef: string;
  usdReference: number;
}

export interface Budget {
  id: string;
  name: string;
  period: string;
  amountUsd: number;
  spentUsd: number;
  policyVersion: string;
  classification: Classification;
}

export interface PolicyRule {
  id: string;
  name: string;
  description: string;
  /** documented encrypted expression, e.g. FHE.le(sum(entries), budget) */
  expression: string;
  version: string;
  active: boolean;
  module: "treasury" | "payroll" | "grants" | "procurement" | "agents";
}

export type OpState =
  | "DRAFT"
  | "VALIDATING"
  | "ENCRYPTING"
  | "READY_FOR_APPROVAL"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "SUBMITTED"
  | "CONFIRMED"
  | "SETTLED"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export interface Evidence {
  label: string;
  value: string;
  kind: "hash" | "policy" | "approval" | "signature" | "timestamp" | "computation" | "idempotency";
  simulated: boolean;
}

export interface FinancialOperation {
  id: string;
  module: "treasury" | "payroll" | "grants" | "procurement" | "agents";
  title: string;
  encRef: string;
  amountUsd?: number;
  state: OpState;
  policyVersion: string;
  idempotencyKey: string;
  txRef?: string;
  createdAt: string;
  updatedAt: string;
  /** Links agent-module operations to their agent + execution trace entry. */
  agentId?: string;
  executionId?: string;
}

export interface PayrollEntry {
  id: string;
  contributorId: string;
  contributorName: string;
  team: string;
  amountUsd: number;
  encRef: string;
}

export interface PolicyCheckResult {
  rule: string;
  expression: string;
  passed: boolean;
  simulated: true;
  detail: string;
}

export interface PayrollBatch {
  id: string;
  period: string;
  state: OpState;
  entries: PayrollEntry[];
  budgetCheck?: PolicyCheckResult;
  limitCheck?: PolicyCheckResult;
  approvalIds: string[];
  txRef?: string;
  evidence: Evidence[];
  idempotencyKey: string;
  policyVersion: string;
  createdAt: string;
  history: { at: string; state: OpState; note: string }[];
}

export interface PayrollContributor {
  id: string;
  name: string;
  wallet: string;
  team: string;
  /** plaintext compensation is NEVER persisted by the platform in production;
     in this sandbox the demo seed stores a reference only */
  compUsd: number;
  encRef: string;
  active: boolean;
}

export interface ApprovalDecisionRecord {
  memberId: string;
  name: string;
  role: Role;
  decision: "approved" | "rejected";
  at: string;
  onBehalfOf?: string;
}

export interface ApprovalDelegation {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  note: string;
  createdAt: string;
  expiresAt: string;
  active: boolean;
}

export interface ApprovalRequest {
  id: string;
  module: FinancialOperation["module"];
  title: string;
  context: string;
  requestedBy: string;
  requiredCount: number;
  decisions: ApprovalDecisionRecord[];
  status: "pending" | "approved" | "rejected" | "expired";
  expiresAt: string;
  opId: string;
  createdAt: string;
}

export interface Milestone {
  id: string;
  name: string;
  amountUsd: number;
  status: "locked" | "ready" | "disbursed";
  dueAt: string;
}

export interface GrantApplication {
  id: string;
  applicant: string;
  title: string;
  summary: string;
  requestedUsd: number;
  status: "submitted" | "review" | "approved" | "rejected";
  score?: number;
  allocationEncRef?: string;
  allocatedUsd?: number;
  milestones: Milestone[];
}

export interface GrantProgram {
  id: string;
  name: string;
  description: string;
  totalUsd: number;
  eligibility: string[];
  applications: GrantApplication[];
  createdAt: string;
}

export interface Vendor {
  id: string;
  name: string;
  category: string;
  registeredAt: string;
}

export interface SealedBid {
  id: string;
  vendorId: string;
  vendorName: string;
  encRef: string;
  amountUsd: number;
  submittedAt: string;
  valid: boolean;
}

export interface ProcurementRequest {
  id: string;
  title: string;
  description: string;
  status: "open" | "evaluating" | "awarded" | "disclosed" | "closed";
  closesAt: string;
  bids: SealedBid[];
  criteria: string[];
  evaluators: string[];
  award?: { vendorId: string; vendorName: string; bidId: string };
  disclosed?: { amountUsd: number; at: string };
}

export interface AgentExecution {
  id: string;
  action: string;
  detail: string;
  state: "proposed" | "policy_check" | "awaiting_approval" | "executed" | "rejected";
  at: string;
  txRef?: string;
}

export interface Agent {
  id: string;
  name: string;
  purpose: string;
  mandate: string[];
  capabilities: string[];
  spendLimitUsd: number;
  spentUsd: number;
  txLimitUsd: number;
  requiresHumanApproval: boolean;
  status: "active" | "paused" | "revoked";
  expiresAt: string;
  executions: AgentExecution[];
}

export interface AuditEvent {
  id: string;
  at: string;
  module: string;
  actor: string;
  action: string;
  detail: string;
  classification: Classification;
  ref?: string;
}

export interface Notif {
  id: string;
  at: string;
  title: string;
  body: string;
  kind: "info" | "success" | "warning" | "critical";
  read: boolean;
}

export interface ApiKey {
  id: string;
  label: string;
  masked: string;
  createdAt: string;
  lastUsed?: string;
  scopes: string[];
  status: "active" | "revoked";
}

export interface WebhookDelivery { id: string; at: string; event: string; code: number; ms: number; }

export interface Webhook {
  id: string;
  url: string;
  events: string[];
  status: "active" | "paused";
  secretMasked: string;
  deliveries: WebhookDelivery[];
}

export interface DisclosureGrant {
  id: string;
  scope: string;
  grantedTo: string;
  grantedBy: string;
  createdAt: string;
  expiresAt: string;
  status: "active" | "revoked";
  note: string;
}

export interface ToastMsg {
  id: string;
  title: string;
  body?: string;
  kind: "info" | "success" | "warning" | "critical";
}

export interface Prefs {
  motion: boolean;
  sound: boolean;
  haptics: boolean;
  compact: boolean;
  /** privacy veil — blur every encrypted reference until hover/tap */
  veil: boolean;
}

export interface WalletState {
  connected: boolean;
  address: string;
  provider: string;
  simulated: true;
}
