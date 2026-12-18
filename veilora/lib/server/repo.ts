/* Typed SQLite repositories. Every org-scoped query filters by org_id to enforce tenant isolation. */
import { randomUUID } from "node:crypto";
import { getDb } from "./db";

const nowIso = () => new Date().toISOString();
const uid = (prefix: string) => `${prefix}_${randomUUID()}`;

type SqlParam = string | number | bigint | null | Uint8Array;
function toSql(value: unknown): SqlParam {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") return value;
  if (value instanceof Uint8Array) return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  return String(value);
}
function all<T>(sql: string, ...params: unknown[]): T[] {
  return getDb().prepare(sql).all(...params.map(toSql)) as T[];
}
function get<T>(sql: string, ...params: unknown[]): T | undefined {
  return getDb().prepare(sql).get(...params.map(toSql)) as T | undefined;
}
function run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
  const r = getDb().prepare(sql).run(...params.map(toSql));
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
}
function setColumns(allowed: readonly string[], patch: Record<string, unknown>): { sql: string; params: unknown[] } | null {
  const keys = Object.keys(patch).filter((k) => allowed.includes(k) && patch[k] !== undefined);
  if (keys.length === 0) return null;
  return { sql: keys.map((k) => `${k} = ?`).join(", "), params: keys.map((k) => patch[k] ?? null) };
}

/* ---------------- organizations ---------------- */
export interface OrganizationRow {
  id: string;
  name: string;
  kind: string;
  owner_wallet: string;
  chain_tx_hash: string | null;
  created_at: string;
}

export function insertOrganization(o: { id: string; name: string; kind: string; ownerWallet: string; txHash?: string | null }): void {
  run(
    `INSERT INTO organizations (id, name, kind, owner_wallet, chain_tx_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    o.id, o.name, o.kind, o.ownerWallet.toLowerCase(), o.txHash ?? null, nowIso(),
  );
}
export function getOrganization(id: string): OrganizationRow | undefined {
  return get<OrganizationRow>(`SELECT * FROM organizations WHERE id = ?`, id);
}
export function listOrganizationsForWallet(wallet: string): (OrganizationRow & { role: string; member_status: string })[] {
  return all(
    `SELECT o.*, m.role AS role, m.status AS member_status FROM organizations o
     JOIN members m ON m.org_id = o.id WHERE m.wallet = ? AND m.status = 'active' ORDER BY o.created_at ASC`,
    wallet.toLowerCase(),
  );
}

/* ---------------- members ---------------- */
export interface MemberRow {
  id: string;
  org_id: string;
  wallet: string;
  display_name: string | null;
  role: string;
  status: string;
  created_at: string;
}

export function upsertMember(m: { orgId: string; wallet: string; role: string; displayName?: string | null }): MemberRow {
  const wallet = m.wallet.toLowerCase();
  const existing = getMember(m.orgId, wallet);
  if (existing) {
    run(`UPDATE members SET role = ?, display_name = COALESCE(?, display_name), status = 'active' WHERE org_id = ? AND wallet = ?`,
      m.role, m.displayName ?? null, m.orgId, wallet);
    return getMember(m.orgId, wallet)!;
  }
  const id = uid("mem");
  run(`INSERT INTO members (id, org_id, wallet, display_name, role, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    id, m.orgId, wallet, m.displayName ?? null, m.role, nowIso());
  return getMember(m.orgId, wallet)!;
}
export function getMember(orgId: string, wallet: string): MemberRow | undefined {
  return get<MemberRow>(`SELECT * FROM members WHERE org_id = ? AND wallet = ?`, orgId, wallet.toLowerCase());
}
export function listMembers(orgId: string): MemberRow[] {
  return all<MemberRow>(`SELECT * FROM members WHERE org_id = ? ORDER BY created_at ASC`, orgId);
}
export function setMemberStatus(orgId: string, wallet: string, status: string): void {
  run(`UPDATE members SET status = ? WHERE org_id = ? AND wallet = ?`, status, orgId, wallet.toLowerCase());
}

/* ---------------- contributors ---------------- */
export interface ContributorRow {
  id: string;
  org_id: string;
  name: string;
  team: string;
  wallet: string;
  active: number;
  created_at: string;
}
export function addContributor(orgId: string, c: { name: string; team?: string; wallet: string }): ContributorRow {
  const id = uid("con");
  run(`INSERT INTO contributors (id, org_id, name, team, wallet, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    id, orgId, c.name, c.team || "Unassigned", c.wallet, nowIso());
  return get<ContributorRow>(`SELECT * FROM contributors WHERE id = ? AND org_id = ?`, id, orgId)!;
}
export function listContributors(orgId: string): ContributorRow[] {
  return all<ContributorRow>(`SELECT * FROM contributors WHERE org_id = ? ORDER BY created_at ASC`, orgId);
}

/* ---------------- sessions & nonces ---------------- */
export interface SessionRow {
  token_hash: string;
  wallet: string;
  active_org_id: string | null;
  created_at: string;
  expires_at: string;
}
export function insertNonce(nonce: string, address: string, expiresAt: string): void {
  run(`INSERT INTO siwe_nonces (nonce, address, expires_at) VALUES (?, ?, ?)`, nonce, address.toLowerCase(), expiresAt);
}
export function consumeNonce(nonce: string, address: string): { nonce: string; address: string; expires_at: string } | undefined {
  const row = get<{ nonce: string; address: string; expires_at: string }>(
    `SELECT * FROM siwe_nonces WHERE nonce = ? AND address = ?`, nonce, address.toLowerCase(),
  );
  if (!row) return undefined;
  run(`DELETE FROM siwe_nonces WHERE nonce = ?`, nonce);
  return row;
}
export function insertSession(s: { tokenHash: string; wallet: string; activeOrgId?: string | null; expiresAt: string }): void {
  run(`INSERT INTO sessions (token_hash, wallet, active_org_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
    s.tokenHash, s.wallet.toLowerCase(), s.activeOrgId ?? null, nowIso(), s.expiresAt);
}
export function getSessionRow(tokenHash: string): SessionRow | undefined {
  const row = get<SessionRow>(`SELECT * FROM sessions WHERE token_hash = ?`, tokenHash);
  if (!row) return undefined;
  if (row.expires_at <= nowIso()) {
    run(`DELETE FROM sessions WHERE token_hash = ?`, tokenHash);
    return undefined;
  }
  return row;
}
export function setSessionOrg(tokenHash: string, orgId: string | null): void {
  run(`UPDATE sessions SET active_org_id = ? WHERE token_hash = ?`, orgId, tokenHash);
}
export function deleteSessionRow(tokenHash: string): void {
  run(`DELETE FROM sessions WHERE token_hash = ?`, tokenHash);
}
/** Revoke every session for a wallet (compromise response: sign out everywhere). */
export function deleteSessionsForWallet(wallet: string): number {
  return run(`DELETE FROM sessions WHERE wallet = ?`, wallet.toLowerCase()).changes;
}

/* ---------------- payroll ---------------- */
export interface BatchRow {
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
export interface EntryRow {
  id: number;
  batch_id: number;
  idx: number;
  contributor_name: string | null;
  team: string | null;
  recipient: string;
  amount_handle: string | null;
}
const BATCH_COLUMNS = [
  "period", "policy_id", "policy_version", "state", "creator", "total_handle", "budget_ok_handle",
  "cap_ok_handle", "budget_passed", "cap_passed", "approval_request_id", "tx_created", "tx_verdict",
  "tx_settled", "updated_at",
] as const;

export function insertBatch(b: {
  orgId: string; chainBatchId: number; period: string; policyId?: string | null; policyVersion?: string | null;
  state: string; creator?: string | null; totalHandle?: string | null; budgetOkHandle?: string | null;
  capOkHandle?: string | null; approvalRequestId?: number | null; txCreated?: string | null;
}): number {
  const existing = getBatchByChainId(b.orgId, b.chainBatchId);
  if (existing) return existing.id;
  const ts = nowIso();
  const res = run(
    `INSERT INTO payroll_batches (org_id, chain_batch_id, period, policy_id, policy_version, state, creator,
      total_handle, budget_ok_handle, cap_ok_handle, approval_request_id, tx_created, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    b.orgId, b.chainBatchId, b.period, b.policyId ?? null, b.policyVersion ?? null, b.state, b.creator ?? null,
    b.totalHandle ?? null, b.budgetOkHandle ?? null, b.capOkHandle ?? null, b.approvalRequestId ?? null,
    b.txCreated ?? null, ts, ts,
  );
  return res.lastInsertRowid;
}
export function getBatchByChainId(orgId: string, chainBatchId: number): BatchRow | undefined {
  return get<BatchRow>(`SELECT * FROM payroll_batches WHERE org_id = ? AND chain_batch_id = ?`, orgId, chainBatchId);
}
export function getBatchById(orgId: string, id: number): BatchRow | undefined {
  return get<BatchRow>(`SELECT * FROM payroll_batches WHERE org_id = ? AND id = ?`, orgId, id);
}
export function listBatches(orgId: string): BatchRow[] {
  return all<BatchRow>(`SELECT * FROM payroll_batches WHERE org_id = ? ORDER BY chain_batch_id DESC`, orgId);
}
export function updateBatch(orgId: string, chainBatchId: number, patch: Partial<Record<(typeof BATCH_COLUMNS)[number], unknown>>): void {
  const set = setColumns(BATCH_COLUMNS, { ...patch, updated_at: nowIso() });
  if (!set) return;
  run(`UPDATE payroll_batches SET ${set.sql} WHERE org_id = ? AND chain_batch_id = ?`, ...set.params, orgId, chainBatchId);
}
export function replaceBatchEntries(
  batchId: number,
  entries: { idx: number; contributorName?: string | null; team?: string | null; recipient: string; amountHandle?: string | null }[],
): void {
  run(`DELETE FROM payroll_entries WHERE batch_id = ?`, batchId);
  for (const e of entries) {
    run(
      `INSERT INTO payroll_entries (batch_id, idx, contributor_name, team, recipient, amount_handle) VALUES (?, ?, ?, ?, ?, ?)`,
      batchId, e.idx, e.contributorName ?? null, e.team ?? null, e.recipient.toLowerCase(), e.amountHandle ?? null,
    );
  }
}
export function listEntries(batchId: number): EntryRow[] {
  return all<EntryRow>(`SELECT * FROM payroll_entries WHERE batch_id = ? ORDER BY idx ASC`, batchId);
}

/* ---------------- approvals ---------------- */
export interface ApprovalRow {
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
}
export interface DecisionRow {
  id: number;
  approval_id: number;
  wallet: string;
  decision: string;
  tx_hash: string | null;
  decided_at: string;
}

export function upsertApproval(a: {
  orgId: string; chainRequestId: number; module: string; opId: string; chainBatchId?: number | null;
  requiredCount: number; approvalCount?: number; status?: string; expiresAt?: string | null; txHash?: string | null;
}): ApprovalRow {
  const existing = getApprovalByChainId(a.orgId, a.chainRequestId);
  if (existing) {
    const nextStatus = a.status ?? existing.status;
    const nextCount = a.approvalCount ?? existing.approval_count;
    run(`UPDATE approvals SET module = ?, op_id = ?, chain_batch_id = COALESCE(?, chain_batch_id), required_count = ?,
         approval_count = ?, status = ?, expires_at = COALESCE(?, expires_at), tx_hash = COALESCE(?, tx_hash)
         WHERE id = ?`,
      a.module, a.opId, a.chainBatchId ?? null, a.requiredCount, nextCount, nextStatus, a.expiresAt ?? null, a.txHash ?? null, existing.id);
    return getApprovalById(a.orgId, existing.id)!;
  }
  run(`INSERT INTO approvals (org_id, chain_request_id, module, op_id, chain_batch_id, required_count, approval_count, status, expires_at, tx_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    a.orgId, a.chainRequestId, a.module, a.opId, a.chainBatchId ?? null, a.requiredCount, a.approvalCount ?? 0,
    a.status ?? "pending", a.expiresAt ?? null, a.txHash ?? null, nowIso());
  return getApprovalByChainId(a.orgId, a.chainRequestId)!;
}
export function getApprovalByChainId(orgId: string, chainRequestId: number): ApprovalRow | undefined {
  return get<ApprovalRow>(`SELECT * FROM approvals WHERE org_id = ? AND chain_request_id = ?`, orgId, chainRequestId);
}
export function getApprovalById(orgId: string, id: number): ApprovalRow | undefined {
  return get<ApprovalRow>(`SELECT * FROM approvals WHERE org_id = ? AND id = ?`, orgId, id);
}
export function listApprovals(orgId: string): ApprovalRow[] {
  return all<ApprovalRow>(`SELECT * FROM approvals WHERE org_id = ? ORDER BY chain_request_id DESC`, orgId);
}
export function insertDecision(d: { approvalId: number; wallet: string; decision: string; txHash?: string | null; decidedAt?: string }): void {
  run(`INSERT OR IGNORE INTO approval_decisions (approval_id, wallet, decision, tx_hash, decided_at) VALUES (?, ?, ?, ?, ?)`,
    d.approvalId, d.wallet.toLowerCase(), d.decision, d.txHash ?? null, d.decidedAt ?? nowIso());
}
export function listDecisions(approvalId: number): DecisionRow[] {
  return all<DecisionRow>(`SELECT * FROM approval_decisions WHERE approval_id = ? ORDER BY id ASC`, approvalId);
}
export function updateApproval(orgId: string, chainRequestId: number, patch: Partial<Record<"status" | "approval_count" | "expires_at" | "tx_hash", unknown>>): void {
  const set = setColumns(["status", "approval_count", "expires_at", "tx_hash"], patch);
  if (!set) return;
  run(`UPDATE approvals SET ${set.sql} WHERE org_id = ? AND chain_request_id = ?`, ...set.params, orgId, chainRequestId);
}

/* ---------------- disclosures ---------------- */
export interface DisclosureRow {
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
export function addDisclosure(d: {
  orgId: string; chainBatchId?: number | null; granteeWallet: string; scope: string; expiresAt?: string | null; txHash?: string | null;
}): DisclosureRow {
  const res = run(`INSERT INTO disclosure_grants (org_id, chain_batch_id, grantee_wallet, scope, expires_at, tx_hash, status, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
    d.orgId, d.chainBatchId ?? null, d.granteeWallet.toLowerCase(), d.scope, d.expiresAt ?? null, d.txHash ?? null, nowIso());
  return get<DisclosureRow>(`SELECT * FROM disclosure_grants WHERE id = ? AND org_id = ?`, res.lastInsertRowid, d.orgId)!;
}
export function listDisclosures(orgId: string): DisclosureRow[] {
  return all<DisclosureRow>(`SELECT * FROM disclosure_grants WHERE org_id = ? ORDER BY id DESC`, orgId);
}
export function revokeDisclosure(orgId: string, id: number): boolean {
  const res = run(`UPDATE disclosure_grants SET status = 'revoked', revoked_at = ? WHERE org_id = ? AND id = ? AND status = 'active'`, nowIso(), orgId, id);
  return res.changes > 0;
}

/* ---------------- evidence ---------------- */
export interface EvidenceRow {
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
export function insertEvidence(e: {
  orgId: string; module: string; action: string; actor?: string | null; classification?: string;
  payloadHash?: string | null; txHash?: string | null; chainBlock?: number | null; logIndex?: number | null;
  detail?: string | null; createdAt?: string;
}): boolean {
  const res = run(
    `INSERT OR IGNORE INTO evidence_events (org_id, module, action, actor, classification, payload_hash, tx_hash, chain_block, log_index, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.orgId, e.module, e.action, e.actor ?? null, e.classification ?? "PUBLIC", e.payloadHash ?? null,
    e.txHash ?? null, e.chainBlock ?? null, e.logIndex ?? null, e.detail ?? null, e.createdAt ?? nowIso(),
  );
  return res.changes > 0;
}
export function getApprovalByChainRequestAnyOrg(chainRequestId: number): ApprovalRow | undefined {
  return get<ApprovalRow>(`SELECT * FROM approvals WHERE chain_request_id = ?`, chainRequestId);
}
export function getBatchByChainIdAnyOrg(chainBatchId: number): BatchRow | undefined {
  return get<BatchRow>(`SELECT * FROM payroll_batches WHERE chain_batch_id = ?`, chainBatchId);
}
export function getGrantAllocationAnyOrg(chainGrantId: number): GrantAllocationRow | undefined {
  return get<GrantAllocationRow>(`SELECT * FROM grant_allocations WHERE chain_grant_id = ?`, chainGrantId);
}
export function listEvidenceForOrgAll(orgId: string): EvidenceRow[] {
  return all<EvidenceRow>(`SELECT * FROM evidence_events WHERE org_id = ? ORDER BY id DESC`, orgId);
}

export function listEvidence(orgId: string, filters: {
  module?: string; classification?: string; q?: string; from?: string; to?: string; limit?: number; cursor?: number;
}): EvidenceRow[] {
  const clauses = ["org_id = ?"];
  const params: unknown[] = [orgId];
  if (filters.module && filters.module !== "all") { clauses.push("module = ?"); params.push(filters.module); }
  if (filters.classification && filters.classification !== "all") { clauses.push("classification = ?"); params.push(filters.classification); }
  if (filters.q) {
    clauses.push("(LOWER(action) LIKE ? OR LOWER(COALESCE(detail,'')) LIKE ? OR LOWER(COALESCE(actor,'')) LIKE ?)");
    const like = `%${filters.q.toLowerCase()}%`;
    params.push(like, like, like);
  }
  if (filters.from) { clauses.push("created_at >= ?"); params.push(filters.from); }
  if (filters.to) { clauses.push("created_at <= ?"); params.push(filters.to); }
  if (filters.cursor) { clauses.push("id < ?"); params.push(filters.cursor); }
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
  params.push(limit);
  return all<EvidenceRow>(`SELECT * FROM evidence_events WHERE ${clauses.join(" AND ")} ORDER BY id DESC LIMIT ?`, ...params);
}
export function countEvidence(orgId: string): number {
  return get<{ c: number }>(`SELECT COUNT(*) AS c FROM evidence_events WHERE org_id = ?`, orgId)?.c ?? 0;
}

/* ---------------- grants ---------------- */
export interface GrantAllocationRow {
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
export interface GrantProgramRow {
  id: number;
  org_id: string;
  chain_program_id: string;
  policy_id: string | null;
  policy_version: string | null;
  tx_hash: string | null;
  created_at: string;
}
export function listGrantPrograms(orgId: string): GrantProgramRow[] {
  return all<GrantProgramRow>(`SELECT * FROM grant_programs WHERE org_id = ? ORDER BY id DESC`, orgId);
}

export function insertGrantProgram(p: { orgId: string; chainProgramId: string; policyId?: string | null; policyVersion?: string | null; txHash?: string | null }): void {
  run(`INSERT OR IGNORE INTO grant_programs (org_id, chain_program_id, policy_id, policy_version, tx_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    p.orgId, p.chainProgramId, p.policyId ?? null, p.policyVersion ?? null, p.txHash ?? null, nowIso());
}
const GRANT_COLUMNS = ["state", "allocation_handle", "within_ceiling_handle", "ceiling_passed", "approval_request_id", "tx_requested", "tx_verdict", "tx_disbursed", "updated_at"] as const;
export function upsertGrantAllocation(g: {
  orgId: string; chainGrantId: number; chainProgramId: string; recipient: string; approvalRequestId?: number | null;
  state?: string; allocationHandle?: string | null; withinCeilingHandle?: string | null; ceilingPassed?: boolean | null; txRequested?: string | null;
}): GrantAllocationRow {
  const existing = getGrantAllocation(g.orgId, g.chainGrantId);
  if (existing) {
    updateGrantAllocation(g.orgId, g.chainGrantId, {
      state: g.state ?? existing.state, approval_request_id: g.approvalRequestId ?? existing.approval_request_id,
      allocation_handle: g.allocationHandle ?? existing.allocation_handle, within_ceiling_handle: g.withinCeilingHandle ?? existing.within_ceiling_handle,
      tx_requested: g.txRequested ?? existing.tx_requested,
    });
    return getGrantAllocation(g.orgId, g.chainGrantId)!;
  }
  const ts = nowIso();
  run(`INSERT INTO grant_allocations (org_id, chain_grant_id, chain_program_id, recipient, approval_request_id, state, allocation_handle, within_ceiling_handle, tx_requested, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    g.orgId, g.chainGrantId, g.chainProgramId, g.recipient, g.approvalRequestId ?? null, g.state ?? "PENDING_APPROVAL",
    g.allocationHandle ?? null, g.withinCeilingHandle ?? null, g.txRequested ?? null, ts, ts);
  return getGrantAllocation(g.orgId, g.chainGrantId)!;
}
export function getGrantAllocation(orgId: string, chainGrantId: number): GrantAllocationRow | undefined {
  return get<GrantAllocationRow>(`SELECT * FROM grant_allocations WHERE org_id = ? AND chain_grant_id = ?`, orgId, chainGrantId);
}
export function listGrantAllocations(orgId: string): GrantAllocationRow[] {
  return all<GrantAllocationRow>(`SELECT * FROM grant_allocations WHERE org_id = ? ORDER BY chain_grant_id DESC`, orgId);
}
export function updateGrantAllocation(orgId: string, chainGrantId: number, patch: Partial<Record<(typeof GRANT_COLUMNS)[number], unknown>>): void {
  const set = setColumns(GRANT_COLUMNS, { ...patch, updated_at: nowIso() });
  if (!set) return;
  run(`UPDATE grant_allocations SET ${set.sql} WHERE org_id = ? AND chain_grant_id = ?`, ...set.params, orgId, chainGrantId);
}

/* ---------------- indexer state ---------------- */
export function getState(key: string): string | undefined {
  return get<{ value: string }>(`SELECT value FROM indexer_state WHERE key = ?`, key)?.value;
}
export function setState(key: string, value: string): void {
  run(`INSERT INTO indexer_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value);
}

/* ---------------- idempotency ---------------- */
export interface IdempotencyRow {
  key: string;
  org_id: string;
  request_hash: string;
  response_json: string | null;
  created_at: string;
}
export function getIdempotency(key: string, orgId: string): IdempotencyRow | undefined {
  return get<IdempotencyRow>(`SELECT * FROM idempotency_keys WHERE key = ? AND org_id = ?`, key, orgId);
}
export function insertIdempotency(key: string, orgId: string, requestHash: string, responseJson: string): void {
  run(`INSERT OR REPLACE INTO idempotency_keys (key, org_id, request_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?)`,
    key, orgId, requestHash, responseJson, nowIso());
}

/* ---------------- API keys ---------------- */
export interface ApiKeyRow {
  id: string;
  org_id: string;
  label: string;
  prefix: string;
  key_hash: string;
  scopes_json: string;
  status: string;
  created_at: string;
  last_used_at: string | null;
}
export function insertApiKey(k: { id: string; orgId: string; label: string; prefix: string; keyHash: string; scopes: string[] }): void {
  run(`INSERT INTO api_keys (id, org_id, label, prefix, key_hash, scopes_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
    k.id, k.orgId, k.label, k.prefix, k.keyHash, JSON.stringify(k.scopes), nowIso());
}
export function listApiKeys(orgId: string): ApiKeyRow[] {
  return all<ApiKeyRow>(`SELECT * FROM api_keys WHERE org_id = ? ORDER BY created_at DESC`, orgId);
}
export function getApiKeyByHash(hash: string): ApiKeyRow | undefined {
  return get<ApiKeyRow>(`SELECT * FROM api_keys WHERE key_hash = ? AND status = 'active'`, hash);
}
export function revokeApiKey(orgId: string, id: string): boolean {
  return run(`UPDATE api_keys SET status = 'revoked' WHERE org_id = ? AND id = ?`, orgId, id).changes > 0;
}
export function touchApiKey(id: string): void {
  run(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`, nowIso(), id);
}

/* ---------------- webhooks ---------------- */
export interface WebhookRow {
  id: string;
  org_id: string;
  url: string;
  events_json: string;
  secret: string;
  active: number;
  created_at: string;
}
export interface DeliveryRow {
  id: string;
  webhook_id: string;
  event: string;
  payload_json: string;
  status: string;
  attempts: number;
  last_error: string | null;
  next_attempt_at: string | null;
  created_at: string;
}
export function insertWebhook(w: { id: string; orgId: string; url: string; events: string[]; secret: string }): void {
  run(`INSERT INTO webhooks (id, org_id, url, events_json, secret, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    w.id, w.orgId, w.url, JSON.stringify(w.events), w.secret, nowIso());
}
export function listWebhooks(orgId: string): WebhookRow[] {
  return all<WebhookRow>(`SELECT * FROM webhooks WHERE org_id = ? ORDER BY created_at DESC`, orgId);
}
export function getWebhook(orgId: string, id: string): WebhookRow | undefined {
  return get<WebhookRow>(`SELECT * FROM webhooks WHERE org_id = ? AND id = ?`, orgId, id);
}
export function getWebhookById(id: string): WebhookRow | undefined {
  return get<WebhookRow>(`SELECT * FROM webhooks WHERE id = ?`, id);
}
export function setWebhookActive(orgId: string, id: string, active: boolean): boolean {
  return run(`UPDATE webhooks SET active = ? WHERE org_id = ? AND id = ?`, active ? 1 : 0, orgId, id).changes > 0;
}
export function deleteWebhook(orgId: string, id: string): boolean {
  run(`DELETE FROM webhook_deliveries WHERE webhook_id IN (SELECT id FROM webhooks WHERE org_id = ? AND id = ?)`, orgId, id);
  return run(`DELETE FROM webhooks WHERE org_id = ? AND id = ?`, orgId, id).changes > 0;
}
export function insertDelivery(d: { id: string; webhookId: string; event: string; payloadJson: string }): void {
  run(`INSERT INTO webhook_deliveries (id, webhook_id, event, payload_json, status, attempts, created_at) VALUES (?, ?, ?, ?, 'pending', 0, ?)`,
    d.id, d.webhookId, d.event, d.payloadJson, nowIso());
}
export function listDueDeliveries(now: string, limit = 20): DeliveryRow[] {
  return all<DeliveryRow>(
    `SELECT * FROM webhook_deliveries WHERE status IN ('pending','retrying') AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
     ORDER BY created_at ASC LIMIT ?`, now, limit,
  );
}
export function listDeliveries(webhookId: string, limit = 20): DeliveryRow[] {
  return all<DeliveryRow>(`SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT ?`, webhookId, limit);
}
export function updateDelivery(id: string, patch: Partial<Record<"status" | "attempts" | "last_error" | "next_attempt_at", unknown>>): void {
  const set = setColumns(["status", "attempts", "last_error", "next_attempt_at"], patch);
  if (!set) return;
  run(`UPDATE webhook_deliveries SET ${set.sql} WHERE id = ?`, ...set.params, id);
}

/* ---------------- rate limits ---------------- */
export function consumeRateLimit(key: string, windowMs: number, limit: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const row = get<{ count: number; window_start: number }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start <= ? THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= ? THEN ? ELSE rate_limits.window_start END
     RETURNING count, window_start`,
    key, now, windowStart, windowStart, now,
  );
  const count = Number(row?.count ?? 1);
  const started = Number(row?.window_start ?? now);
  return {
    allowed: count <= limit,
    retryAfterSec: count <= limit ? 0 : Math.max(1, Math.ceil((started + windowMs - now) / 1000)),
  };
}
