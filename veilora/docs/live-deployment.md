# Live Deployment Guide — BNB Smart Chain Testnet (chainId 97)

## Prerequisites

- Node.js ≥ 22.23.4 (required by Hardhat 3 and `node:sqlite`).
- A funded BSC testnet deployer wallet (`BSC_TESTNET_PRIVATE_KEY`), plus two approver wallets (`BSC_TESTNET_APPROVER_PRIVATE_KEY`, `BSC_TESTNET_APPROVER2_PRIVATE_KEY`) for the seeded demo.
- RPC URL for BSC testnet (default public endpoint works for testing).
- Zama Protocol v0.14 supports BSC testnet (hosted relayer `https://relayer.testnet.zama.org`, no API key for testnet; chain preset `bscTestnet` in `@zama-fhe/sdk/chains`).

## 1. Contracts

```bash
cd veilora/contracts
cp .env.example .env    # set BSC_TESTNET_RPC_URL, BSC_TESTNET_PRIVATE_KEY, approver keys
npm ci
npm test                # Hardhat 3 local FHEVM test suite (also run in CI)
npm run build           # compile + export ABIs → ../lib/chain/abis.json & deployments/abis.json
npx hardhat ignition deploy --profile production --network bscTestnet ignition/modules/Veilora.ts
npm run write-deployment:bsc   # verifies bytecode on RPC → deployments/bscTestnet.json with status "deployed"
```

`write-deployment.ts` only marks the manifest `deployed` after verifying bytecode exists at each recorded address on the RPC. Never hand-edit addresses without deploying; never commit private keys.

Optional seeded demo entities (org, policy, contributors, treasury funding):

```bash
npm run seed:bsc
```

## 2. Web server configuration

Create `veilora/.env.local` (see `.env.example`):

```dotenv
NEXT_PUBLIC_VEILORA_MODE=live
NEXT_PUBLIC_BSC_TESTNET_RPC_URL=https://bsc-testnet.bnbchain.org
BSC_TESTNET_RPC_URL=https://bsc-testnet.bnbchain.org
VEILORA_DB_PATH=./.data/veilora.db
VEILORA_CRON_SECRET=<random-secret>
```

`lib/mode.ts` enables live writes only when **both** `NEXT_PUBLIC_VEILORA_MODE=live` and `contracts/deployments/bscTestnet.json` has `status: "deployed"`. The current manifest is deployed (10 contracts, chain 97, block 148862636) and `/api/v1/health` reports `mode: live`, `deployment.status: deployed`, `rpc.ok: true`.

## 3. Database & migrations

SQLite (via Node `node:sqlite`) is created/migrated idempotently on first request (`lib/server/schema.ts`, WAL mode). The DB stores SIWE nonces/sessions, organizations, members, contributors, payroll batch projections, approvals/decisions, disclosure grants, evidence events, grant records, API keys, webhooks and idempotency keys. Path: `VEILORA_DB_PATH`.

## 4. Live verification flow (flagship)

1. Open `/live`, connect an injected EVM wallet, switch to chain 97, sign in with Ethereum (SIWE).
2. Create an organization → wallet sends `VeilOrganizationRegistry.registerOrganization(orgId, name, kind)`; the server verifies the receipt and `OrganizationRegistered` event before recording it and setting the active org.
3. Grant on-chain roles in `/live/organization` (Financial controller, Payroll administrator, Approver ×2) — each role grant is a verified `grantRole` transaction.
4. `/live/payroll`:
   - Register policy version (controller) and `setPolicy(encryptedBudget, encryptedCap)` via Zama SDK encrypted inputs.
   - Add contributors (server metadata) → select entries with local amounts → client encrypts each amount as `euint64` bound to `VeilPayrollManager` → `createBatch(orgId, periodHash, recipients, encryptedAmounts, inputProof)`.
   - Server decodes calldata, verifies recipients/period hash/count, reads on-chain batch entries and metadata.
   - Finalize verdict: client fetches KMS-signed public decryptions of budget and cap `ebool` handles via `sdk.decryption.decryptPublicValues`, calls `finalizePolicyVerdict`.
   - Request approval: `requestBatchApproval(batchId)` → request #; approvers decide on-chain in `/live/approvals` (`VeilApprovalManager.decide(requestId, approve)`), server verifies `DecisionRecorded`.
   - Controller settles: `settleBatch(batchId)` → treasury releases encrypted entries to each recipient; server records confirmed until indexer reaches 3 confirmations.
   - Disclosure: controller calls `grantDisclosure(batchId, grantee)`; granted wallet decrypts the aggregate with `sdk.decryption.decryptValues` (permit signed by wallet). Ungranted wallets are blocked by `canUserDecryptTotal` and can record a verified denial via `/disclosure-attempts`.
5. `/live/treasury`: encrypted budget/fund, `evaluateHeadroom` → public decrypt → `verifyHeadroom`, `grantDisclosure` ACL + governance revocation.
6. `/live/grants`: `createProgram(encryptedCeiling)`, `requestGrant(encryptedAllocation)`, KMS ceiling verdict, 2-of-2 approval, `disburseGrant`.
7. `/live/evidence`: filtered evidence ledger, cursor pagination, JSON export, manual indexer sync (`POST /api/v1/indexer/sync`).
8. `/live/developer`: scoped API keys (`vlk_live_*`, shown once, SHA-256 hashed), HMAC webhooks (secret shown once), deployment manifest status.

## 5. Indexer & webhooks

- Indexer: `POST /api/v1/indexer/sync` with a session cookie or `x-cron-secret` header. Scans from `last_block`, requires 3 confirmations, marks batches `SETTLED` only after confirmations, emits webhook events, and reconciles reorged logs.
- Webhooks: https-only URLs; deliveries are signed `X-Veilora-Signature: sha256=<hmac>`; payloads include unique `id` for idempotent consumers; max 5 attempts then dead-letter status.
- API keys: `Authorization: Bearer vlk_live_…`, read-only, scopes `payroll:read`, `treasury:read`, `evidence:read`, `webhooks:write`, rate limit 60/min, revocable.

## 6. Docker

```bash
cd veilora
docker compose up --build
# server on http://localhost:3000, SQLite on volume veilora-data at /data/veilora.db
```

Set `NEXT_PUBLIC_VEILORA_MODE=live` and `BSC_TESTNET_RPC_URL` in the compose env only after the deployment manifest is `deployed` (note: `NEXT_PUBLIC_*` is baked at build time, so rebuild the image after changing it).

## 7. Known limitations (documented, never hidden)

- The live manifest is deployed at block 148862636 on BSC testnet; redeploying requires updating `contracts/deployments/bscTestnet.json` and rebuilding. `VeilPayrollManager.settleBatch` is chunked (`SETTLE_CHUNK_SIZE = 8`) to respect Zama's 5M per-tx HCU depth limit; 24 entries settle in 3 transactions.
- `VeilConfidentialToken` is a demo settlement asset (not ERC-20/ERC-7984). `confidentialTransferFrom` is module-gated; there is no DEX or fiat off-ramp.
- User decryption ACL grants are persistent on-chain; expiry/revocation in the ledger is prospective governance metadata only.
- Public metadata (addresses, timing, gas, entry counts, verdict booleans) remains visible; see `docs/privacy-and-threat-model.md`.
- Live treasury funding requires the connected wallet to already hold vcUSD (minted by the governor); a faucet UI is intentionally not faked.
