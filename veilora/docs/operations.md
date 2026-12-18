# Testing, Operations & Incident Response

## Test matrix

| Layer | Command | Coverage |
| --- | --- | --- |
| Contracts | `cd veilora/contracts && npm test` | 30 Hardhat 3 + FHEVM v0.14 tests across 10 contracts: organizations/roles, policy engine, approvals/expiry/duplicates, audit registry, confidential token, treasury fund/release/withdraw/headroom, payroll flagship (incl. 24-entry HCU measurement & tampered proof revert), grants, procurement sealed bids, policy guard mandates. |
| Web unit/integration | `cd veilora && npm test` | Vitest (Node): SQLite schema/repo, SIWE auth + session + RBAC, chain verification/calldata checks, indexer (3 confirmations + reorg), webhooks HMAC/retries/URL validation, domain helpers (payroll CSV, state machine, grants, procurement, treasury), versioned persistence schema, live chain helpers, sandbox store slices (payroll workflow, policy violation, rejection/expiry/delegation, RBAC/pause/last-owner, agents mandate/gate, grants approval/disbursement, treasury thresholds, procurement ordering), security headers/CSRF/tenant-isolation/backup (`tests/server/security.test.ts`, see `docs/hardening.md`). |
| Web static | `cd veilora && npm run typecheck` / `npm run lint` | TypeScript strict over app, components, lib, tests and Playwright specs; ESLint flat config (0 errors, graduated warnings). |
| Browser E2E | `cd veilora && npm run test:e2e` | Playwright Chromium: landing → live preview; demo sign-in → payroll validate + encrypt → reload persistence; RBAC denial (Contributor) and owner access. Starts `npm run dev` unless `E2E_BASE_URL` is set. |
| Live HTTP smoke | `cd veilora && npm run smoke:live [baseUrl]` | Health envelope, unauthenticated 401, SIWE nonce validation, malformed SIWE rejection, `/live` and `/` rendering. |
| Contract build gate | `cd veilora/contracts && npm run build` | `hardhat build` + ABIs export. |

CI (`.github/workflows/ci.yml`) runs contracts, web (typecheck, tests, build, smoke against `npm run start`), and Playwright E2E.

## Environment

See `veilora/.env.example`. Required in production: `VEILORA_DB_PATH`, `BSC_TESTNET_RPC_URL`, and after contract deployment `NEXT_PUBLIC_VEILORA_MODE=live` (build-time variable) + `NEXT_PUBLIC_BSC_TESTNET_RPC_URL`. Optional `VEILORA_CRON_SECRET` for indexer sync.

## Deployment

- Dockerfile (multi-stage, non-root user, healthcheck `/api/v1/health`, volume `/data`) + `docker-compose.yml`.
- SQLite schema is applied idempotently on first DB access; WAL mode, `synchronous=FULL`, busy timeout enabled. Back up with `npm run backup:db` (online `VACUUM INTO`, integrity-checked, refuses overwrites) or copy `/data/veilora.db*` (including `-wal`/`-shm` or checkpoint first).
- Contracts deploy via Hardhat Ignition (`contracts/ignition/modules/Veilora.ts`) then `npm run write-deployment:bsc`.

## Observability

- Structured JSON logs from `lib/server/log.ts` with route/request context and error taxonomy.
- Health endpoint `/api/v1/health` reports mode, deployment manifest summary, DB integrity status (`PRAGMA integrity_check`), RPC reachability/block, last indexed block and `indexerLagBlocks`.
- Evidence ledger (`/api/v1/evidence/events`) is the audit source of truth; `POST /api/v1/indexer/sync` returns sync summaries.

## Incident response

1. **Suspected key compromise (controller/approver/owner)**: engage emergency pause on-chain via `VeilOrganizationRegistry.setPaused(orgId, true)` (owner or security admin) and record via `/api/v1/organizations/:id/pause`; revoke API keys; rotate `VEILORA_CRON_SECRET`; sign out sessions by clearing DB `sessions` rows.
2. **Suspicious disclosure / ACL misuse**: revoke active governance disclosures (`DELETE /api/v1/treasury/disclosures/:id`, or payroll disclosure ledger); note on-chain ACL grants are persistent — rotate recipient keys/contracts as needed. Review `/api/v1/evidence/events?module=security`.
3. **RPC / indexer failure**: `GET /api/v1/health` reports `rpc.ok=false`; client retries are bounded. When RPC recovers, invoke `POST /api/v1/indexer/sync`; reorg handling reconciles logs below confirmation depth.
4. **Webhook endpoint down**: deliveries retry up to 5 attempts then dead-letter; inspect `deliveries` via `GET /api/v1/webhooks`.
5. **Database recovery**: stop the server, restore the `npm run backup:db` output (or `/data/veilora.db*`) over `VEILORA_DB_PATH`, restart, then re-run `POST /api/v1/indexer/sync` (and re-verify recent submitted txs) to rebuild projections from chain events.
6. **Contract bug**: pause org (`OrgInactive` blocks all modules for that org); contracts are not upgradeable proxies — deploy fixed suite, migrate org membership, preserve evidence history from old `VeilAuditRegistry`.

## Known gaps (explicit)

- Contracts are unaudited; do not deploy to mainnet without an audit and multisig ownership.
- No rate-limit storage beyond in-process memory for session nonce and API keys; for multi-instance deployments use Redis or edge rate limiting.
- SQLite is single-node; PostgreSQL migration is required for horizontal scale.
- Live mode is deployed on BSC testnet (chain 97, 10 contracts, seeded 24-entry payroll + grant evidence); the sandbox remains explicitly simulated and separately labelled. `VeilPayrollManager.settleBatch` settles up to 8 entries per transaction to stay below Zama's 5M per-transaction HCU depth limit.
