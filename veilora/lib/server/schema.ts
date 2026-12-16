/* SQLite schema for VEILORA server persistence (tenant-isolated by org_id on every table).
   No plaintext compensation amounts, bids, allocations, secrets or private keys are stored. */

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  owner_wallet TEXT NOT NULL,
  chain_tx_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  wallet TEXT NOT NULL,
  display_name TEXT,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  UNIQUE(org_id, wallet)
);
CREATE INDEX IF NOT EXISTS idx_members_org ON members(org_id);
CREATE INDEX IF NOT EXISTS idx_members_wallet ON members(wallet);

CREATE TABLE IF NOT EXISTS contributors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  team TEXT NOT NULL DEFAULT 'Unassigned',
  wallet TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contributors_org ON contributors(org_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  active_org_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS siwe_nonces (
  nonce TEXT PRIMARY KEY,
  address TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payroll_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL,
  chain_batch_id INTEGER NOT NULL,
  period TEXT NOT NULL,
  policy_id TEXT,
  policy_version TEXT,
  state TEXT NOT NULL,
  creator TEXT,
  total_handle TEXT,
  budget_ok_handle TEXT,
  cap_ok_handle TEXT,
  budget_passed INTEGER,
  cap_passed INTEGER,
  approval_request_id INTEGER,
  tx_created TEXT,
  tx_verdict TEXT,
  tx_settled TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(org_id, chain_batch_id)
);
CREATE INDEX IF NOT EXISTS idx_batches_org ON payroll_batches(org_id);

CREATE TABLE IF NOT EXISTS payroll_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES payroll_batches(id),
  idx INTEGER NOT NULL,
  contributor_name TEXT,
  team TEXT,
  recipient TEXT NOT NULL,
  amount_handle TEXT,
  UNIQUE(batch_id, idx)
);

CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL,
  chain_request_id INTEGER NOT NULL,
  module TEXT NOT NULL,
  op_id TEXT NOT NULL,
  chain_batch_id INTEGER,
  required_count INTEGER NOT NULL,
  approval_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TEXT,
  tx_hash TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(org_id, chain_request_id)
);
CREATE INDEX IF NOT EXISTS idx_approvals_org ON approvals(org_id);

CREATE TABLE IF NOT EXISTS approval_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  approval_id INTEGER NOT NULL REFERENCES approvals(id),
  wallet TEXT NOT NULL,
  decision TEXT NOT NULL,
  tx_hash TEXT,
  decided_at TEXT NOT NULL,
  UNIQUE(approval_id, wallet)
);

CREATE TABLE IF NOT EXISTS disclosure_grants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL,
  chain_batch_id INTEGER,
  grantee_wallet TEXT NOT NULL,
  scope TEXT NOT NULL,
  expires_at TEXT,
  tx_hash TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_disclosures_org ON disclosure_grants(org_id);

CREATE TABLE IF NOT EXISTS evidence_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL,
  module TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT,
  classification TEXT NOT NULL DEFAULT 'PUBLIC',
  payload_hash TEXT,
  tx_hash TEXT,
  chain_block INTEGER,
  log_index INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_evidence_org ON evidence_events(org_id);

CREATE TABLE IF NOT EXISTS grant_programs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL,
  chain_program_id TEXT NOT NULL,
  policy_id TEXT,
  policy_version TEXT,
  tx_hash TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(org_id, chain_program_id)
);

CREATE TABLE IF NOT EXISTS grant_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL,
  chain_grant_id INTEGER NOT NULL,
  chain_program_id TEXT NOT NULL,
  recipient TEXT NOT NULL,
  approval_request_id INTEGER,
  state TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
  allocation_handle TEXT,
  within_ceiling_handle TEXT,
  ceiling_passed INTEGER,
  tx_requested TEXT,
  tx_verdict TEXT,
  tx_disbursed TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(org_id, chain_grant_id)
);
CREATE INDEX IF NOT EXISTS idx_grant_allocations_org ON grant_allocations(org_id);

CREATE TABLE IF NOT EXISTS indexer_state (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  label TEXT NOT NULL,
  prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_keys_org ON api_keys(org_id);

CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  url TEXT NOT NULL,
  events_json TEXT NOT NULL,
  secret TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhooks_org ON webhooks(org_id);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES webhooks(id),
  event TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
`;
