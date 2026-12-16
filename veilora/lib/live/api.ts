/* Typed client for VEILORA live API routes (/api/auth, /api/v1). Same-origin cookie session. */
import type { Role } from "@/lib/types";

export class LiveApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status: number, code = "error") {
    super(message);
    this.name = "LiveApiError";
    this.status = status;
    this.code = code;
  }
}

function idemKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function liveApi<T>(path: string, options: { method?: string; json?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const method = options.method ?? (options.json !== undefined ? "POST" : "GET");
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  let body: string | undefined;
  if (options.json !== undefined) {
    body = JSON.stringify(options.json);
    headers["Content-Type"] = "application/json";
    if (method !== "GET" && method !== "HEAD" && !headers["Idempotency-Key"]) headers["Idempotency-Key"] = idemKey();
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new LiveApiError("Network error — check your connection to the VEILORA server.", 0, "network_error");
  }
  const text = await res.text();
  let parsed: unknown = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  if (!res.ok) {
    const err = (parsed as { error?: { code?: string; message?: string } } | null)?.error;
    throw new LiveApiError(err?.message ?? `Request failed (${res.status})`, res.status, err?.code ?? "error");
  }
  if (parsed && typeof parsed === "object" && "data" in parsed) return (parsed as { data: T }).data;
  return parsed as T;
}

/* ---------------- shared shapes ---------------- */
export interface OrgSummary {
  id: string;
  name: string;
  kind: string;
  role: Role;
  createdAt: string;
}

export interface SessionResponse {
  wallet: string | null;
  organizations: OrgSummary[];
  activeOrgId: string | null;
}

export interface LiveMember {
  id: string;
  org_id: string;
  wallet: string;
  display_name: string | null;
  role: string;
  status: string;
  created_at: string;
}

export interface LiveContributor {
  id: string;
  org_id: string;
  name: string;
  team: string;
  wallet: string;
  active: number;
  created_at: string;
}

export interface LiveEntry {
  idx: number;
  contributorName: string | null;
  team: string | null;
  recipient: string;
  amountHandle: string | null;
}

export interface LiveApproval {
  id: number;
  org_id: string;
  chain_request_id: number;
  module: string;
  op_id: string;
  chain_batch_id: number | null;
  required_count: number;
  approval_count: number;
  status: string;
  expires_at: string | null;
  tx_hash: string | null;
  created_at: string;
  decisions?: { id: number; approval_id: number; wallet: string; decision: string; tx_hash: string | null; decided_at: string }[];
}

export interface LiveDisclosure {
  id: number;
  org_id: string;
  chain_batch_id: number | null;
  grantee_wallet: string;
  scope: string;
  expires_at: string | null;
  tx_hash: string | null;
  status: string;
  created_at: string;
  revoked_at: string | null;
}

export interface LiveBatchRow {
  id: number;
  org_id: string;
  chain_batch_id: number;
  period: string;
  policy_id: string | null;
  policy_version: string | null;
  state: string;
  creator: string | null;
  total_handle: string | null;
  budget_ok_handle: string | null;
  cap_ok_handle: string | null;
  budget_passed: number | null;
  cap_passed: number | null;
  approval_request_id: number | null;
  tx_created: string | null;
  tx_verdict: string | null;
  tx_settled: string | null;
  created_at: string;
  updated_at: string;
}

export interface LiveBatchDetail extends LiveBatchRow {
  entries: LiveEntry[];
  approval: LiveApproval | null;
  disclosures: LiveDisclosure[];
}

export interface LiveTreasuryState {
  token: { address: string; symbol: string; decimals: number };
  treasury: string;
  payroll: string;
  approvalManager: string;
  organizationRegistry: string;
  policyEngine: string;
  recordHandle: string;
  budgetHandle: string;
  headroomHandle: string;
  hasBudget: boolean;
  budgetPolicyId: string;
  budgetVersion: string;
  lastHeadroomOk: boolean;
}

export interface LiveEvidence {
  id: number;
  org_id: string;
  module: string;
  action: string;
  actor: string | null;
  classification: string;
  payload_hash: string | null;
  tx_hash: string | null;
  chain_block: number | null;
  log_index: number | null;
  detail: string | null;
  created_at: string;
}

export interface LiveGrantProgram {
  id: number;
  org_id: string;
  chain_program_id: string;
  policy_id: string | null;
  policy_version: string | null;
  tx_hash: string | null;
  created_at: string;
}

export interface LiveGrantAllocation {
  id: number;
  org_id: string;
  chain_grant_id: number;
  chain_program_id: string;
  recipient: string;
  approval_request_id: number | null;
  state: string;
  allocation_handle: string | null;
  within_ceiling_handle: string | null;
  ceiling_passed: number | null;
  tx_requested: string | null;
  tx_verdict: string | null;
  tx_disbursed: string | null;
  created_at: string;
  updated_at: string;
}

export interface LiveApiKey {
  id: string;
  label: string;
  masked: string;
  scopes: string[];
  status: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface LiveWebhook {
  id: string;
  url: string;
  events: string[];
  secretMasked: string;
  active: boolean;
  createdAt: string;
  deliveries: { id: string; event: string; status: string; attempts: number; lastError: string | null; createdAt: string }[];
}

export interface LiveHealth {
  ok: boolean;
  mode: string;
  deployment: { status: string; chainId: number; contractsConfigured: number };
  db: string;
  rpc: { ok: boolean; chainId?: number; blockNumber?: string; error?: string };
  lastIndexedBlock: string;
}
