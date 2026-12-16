# VEILORA Architecture

## 1. Runtime modes

| Mode | Entry point | Cryptography | Chain | Persistence | Auth |
| --- | --- | --- | --- | --- | --- |
| **Sandbox** (default) | `/`, `/command`, `/payroll`, ... | WebCrypto AES-256-GCM simulation (`lib/simcrypto.ts`) — explicitly labeled SIM | None (SIM_ references) | Browser `localStorage` (`veilora.workspace.v2`) | Demo localStorage session (`veilora.auth.v1`) |
| **Live** (deployed on BSC testnet) | `/live`, `/live/*` | Real Zama Protocol SDK `@zama-fhe/sdk@3.9.2` (client encryption, public + user decryption) against fhEVM v0.14 contracts | BNB Smart Chain testnet (chainId 97) | Server SQLite (`node:sqlite`) + verified chain events | Sign-In With Ethereum (EIP-4361) over HttpOnly cookie session |

`lib/mode.ts` computes `IS_LIVE = NEXT_PUBLIC_VEILORA_MODE==="live" && DEPLOYMENT.status==="deployed"`. The deployment manifest `contracts/deployments/bscTestnet.json` records `status: "deployed"` (10 verified contracts on chain 97, block 148862636), so `/live` runs on-chain live. `VeilPayrollManager.settleBatch` releases `SETTLE_CHUNK_SIZE = 8` entries per transaction and returns `remaining`; callers loop until zero so 24 entries settle in 3 transactions under Zama's 5M per-tx HCU depth limit.

## 2. Smart contracts (10, Hardhat 3 + Zama FHEVM v0.14)

`veilora/contracts/contracts/`:

- `VeilOrganizationRegistry` — on-chain org identity, owner, role hashes (`VEIL_CONTROLLER`, `VEIL_PAYROLL_ADMIN`, `VEIL_APPROVER`, `VEIL_AUDITOR`, `VEIL_SECURITY_ADMIN`), pause, ownership transfer.
- `VeilPolicyEngine` — immutable policy versions (`registerPolicyVersion`, `setPolicyActive`, `requireActive`).
- `VeilConfidentialToken` — vcUSD (2 decimals) with encrypted `euint64` balances, module-gated `confidentialTransferFrom`; transfers clamp to zero on insufficient balance without revealing amounts.
- `VeilConfidentialTreasury` — encrypted org record + encrypted budget, `fund`, `release` (only settlement modules), confidential withdrawals (`proposeWithdrawal` → 2-of-2 approval → `executeWithdrawal`), `evaluateHeadroom` → KMS public decryption → `verifyHeadroom`, persistent ACL `grantDisclosure`.
- `VeilPayrollManager` — `setPolicy(encryptedBudget, encryptedCap)`, `createBatch(recipients, encryptedAmounts)` computes `FHE.sum` + `FHE.le` verdicts, `finalizePolicyVerdict` verifies KMS signatures, `requestBatchApproval` (2-of-2, 72h), `settleBatch` releases each encrypted entry via treasury, `grantDisclosure` grants aggregate-only ACL.
- `VeilGrantManager` — encrypted program ceiling, `requestGrant` (encrypted allocation, ceiling verdict + 2-of-2 request), `finalizeCeilingVerdict`, `disburseGrant`.
- `VeilProcurementManager` — sealed bids, `evaluateLowestBid`, KMS-finalized winner, optional winning-amount disclosure window.
- `VeilApprovalManager` — generic 2-of-N approvals: `createRequest`, `decide`, `expire`, `isApproved`, duplicate-request prevention per `(org, module, opId)`.
- `VeilAuditRegistry` — writer-gated append-only on-chain evidence records.
- `VeilPolicyGuard` — agent mandates: status/expiry/action checks, encrypted preauthorization, one-time consume, encrypted spend tracking.

Contracts are compiled, tested with Hardhat 3 (`contracts/test/*.test.ts`), ABIs exported to `lib/chain/abis.json` and `contracts/deployments/abis.json`, and deployed via Hardhat Ignition (`contracts/ignition/modules/Veilora.ts`) — see `docs/live-deployment.md`.

## 3. Server API (`veilora/app/api` + `veilora/lib/server`)

- **Auth**: `GET /api/auth/nonce` issues a SIWE message (chain 97 only); `POST /api/auth/verify` verifies signature via viem `verifyMessage` and sets an 8h HttpOnly cookie (`veilora_session`, SHA-256 hashed in DB); `GET/DELETE /api/auth/session`.
- **Authorization**: `lib/server/authz.ts` resolves either a session cookie or `Authorization: Bearer vlk_live_…` key (read-only, scope-limited, 60 req/min) and maps the member role through the shared RBAC matrix (`lib/rbac.ts`).
- **Verification principle**: mutating `/api/v1` routes never trust client payloads. Every module change is derived from a BSC testnet receipt/event (`lib/server/chain.ts#verifyTx`) plus calldata cross-checks (`lib/server/sync.ts`). `/api/v1/payroll/batches` POST also decodes the transaction calldata to verify period hash, recipients and encrypted input count.
- **Idempotency**: `withIdempotency` requires `Idempotency-Key: 8–128 chars`, stores request hash + response per org, returns stored response on replay, 409 on payload mismatch.
- **Tenant isolation**: every query is scoped by `org_id`; membership is checked on every request; cross-org access returns 404/403.
- **Database**: SQLite via Node built-in `node:sqlite` (`lib/server/schema.ts`), path `VEILORA_DB_PATH` (default `.data/veilora.db`), WAL mode, foreign keys on.
- **Indexer**: `lib/server/indexer.ts` scans blocks (3 confirmation depth), decodes protocol events, marks batches `SETTLED` only after confirmations, and is reorg-tolerant (cursor + state table). Trigger via `POST /api/v1/indexer/sync` with session or `x-cron-secret`.
- **Webhooks**: `lib/server/webhooks.ts` signs payloads with HMAC-SHA256 (`X-Veilora-Signature`), validates https URLs, delivers with bounded retries (max 5 attempts) and records deliveries/DLQ state.
- **Route handlers** (all under `/api/v1`): organizations (create/list/select, members, contributors, pause), payroll batches (create, detail, policy-verdict, approval-request, approvals, execution, disclosures, disclosure-attempts), approvals (list, decisions), treasury (assets, disclosures grant/revoke), grants (programs, allocations, verdict, execution), evidence events (filters + cursor pagination), API keys, webhooks (CRUD, test), indexer sync, health.

Every response uses `{ data, sim: false }` on success and `{ error: { code, message } }` on failure with the documented error taxonomy (`lib/server/api.ts`).

## 4. Live client (`veilora/lib/live`, `app/(live)/live`)

- `wagmi.ts` — wagmi v2 config, injected connector, BSC testnet (97), `NEXT_PUBLIC_BSC_TESTNET_RPC_URL`.
- `LiveAuth.tsx` — wagmi + react-query providers and SIWE session context (`connectWallet`, `switchChain`, `signIn`, `signOut`, `selectOrg`).
- `useLive.ts` — unified hook exposing viem read/write helpers (wait for receipt, revert if status ≠ success), and Zama SDK operations:
  - `encrypt(contract, values)` → `sdk.encrypt({ values, contractAddress, userAddress })`
  - `decryptPublic(handles)` → `sdk.decryption.decryptPublicValues(handles)`
  - `decryptUser(entries)` → `sdk.decryption.decryptValues(entries)`
- `zama.ts` — `createZamaSdk()` built with `@zama-fhe/sdk/viem` `createConfig`, `@zama-fhe/sdk/web` `web()`, and the `bscTestnet` preset from `@zama-fhe/sdk/chains`.
- Pages: `/live` (onboarding + health + snapshot), `/live/payroll` (policy, contributors, encrypted batch, KMS verdict, approval request, settle, disclosure/grant/deny), `/live/treasury` (budget/fund, headroom verdict, disclosure ACL), `/live/approvals`, `/live/grants`, `/live/evidence`, `/live/organization`, `/live/developer`.

## 5. Sandbox frontend architecture (`veilora/lib/store`, `lib/domain`)

- `lib/domain/*`: pure helpers — payroll CSV/totals/lint, strict 12-state operation state machine (`OP_TRANSITIONS`, same-state rejected), grants budget/milestone logic, procurement scoring, treasury health.
- `lib/store/schema.ts`: versioned envelope `{ v: 2, state }` (`STORAGE_KEY = veilora.workspace.v2`), structural validation with seed defaults merge, corrupt/legacy input safely discarded. Legacy v1 key is removed.
- `lib/store/actions/*`: pure slice factories (`payroll`, `approvals`, `treasury`, `grants`, `procurement`, `agents`, `organization`, `developer`, `identity`, `demo`) depending only on `ActionCtx` — unit-testable in Node without React (`tests/store/harness.ts`).
- `lib/store/index.tsx`: React provider — synchronous commit ref, hydration/persistence, cross-tab storage sync, native approval expiry sweep (survives workspace reset), toasts, timers, audio/haptics, RBAC helpers and persona sync with the demo session.
- `components/RouteGuard.tsx`: route allow-list plus `Permitted`/`usePerm` action gates.
- Sandbox auth/billing (`lib/auth.tsx`): localStorage demo sessions, 7-day trial, simulated checkout (`SIM_PAY_*` refs). No server dependency.
