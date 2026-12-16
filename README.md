# VEILORA

**Confidential Financial Operations Infrastructure**
*Your financial operations. Your rules. Your privacy.*

Organizations — enterprises, DAOs, foundations, NGOs, grant programs, procurement teams and autonomous agents — need blockchain programmability without publishing the sensitive economic information inside their operations. VEILORA is a confidential financial operating system that lets them compute, authorize, settle and prove financial workflows under encryption.

Built for the **BNB Privacy Hackathon** (Zama Confidential Onchain Finance track) by **AI Azimara** · Target chain: **BNB Smart Chain testnet (chainId 97)** · Confidential computation: **Zama Protocol FHEVM v0.14**.

**Repository:** https://github.com/BROCKUGANDA/veilora · **Live app:** https://veilora.aiazimara.com · **Live on BSC testnet:** https://veilora.aiazimara.com/live

> **Read the honesty contract first.** This repository ships (1) a complete browser-local **sandbox platform** whose cryptography/settlement are explicitly simulated, (2) a **deployed and tested fhEVM contract suite on BSC testnet**, (3) a **server API** (SIWE auth, SQLite tenancy, verified-event projection, reorg-aware indexer, webhooks), and (4) a **live-mode frontend** wired to the real Zama SDK and wagmi. The BSC testnet deployment manifest (`veilora/contracts/deployments/bscTestnet.json`) is **`deployed`** (10 contracts, seeded 24-entry encrypted payroll + grant evidence) and `/live` is on-chain live. Nothing in this repository fabricates a transaction hash, balance, decryption or deployment address.

## Deployed contracts — BSC testnet (chainId 97)

Manifest: `veilora/contracts/deployments/bscTestnet.json` (`status: deployed`, block `148862636`, deployer `0x06E3cfc7F29f91D9E4a7Fb06A40058094b3D6303`) · Seeded evidence: `veilora/contracts/deployments/bscTestnet.evidence.json` · Live app: **https://veilora.aiazimara.com/live**

| Contract | Address |
| --- | --- |
| VeilPayrollManager | [`0xC1aaba107fB1fb38105278d5BFEcf105cf83FDcb`](https://testnet.bscscan.com/address/0xC1aaba107fB1fb38105278d5BFEcf105cf83FDcb) |
| VeilConfidentialTreasury | [`0xAE513eBA9ac17E89dCC98193868b15FF813E99d0`](https://testnet.bscscan.com/address/0xAE513eBA9ac17E89dCC98193868b15FF813E99d0) |
| VeilConfidentialToken | [`0xb644F4948778306CaD7265D76Ff84adb3297f324`](https://testnet.bscscan.com/address/0xb644F4948778306CaD7265D76Ff84adb3297f324) |
| VeilOrganizationRegistry | [`0xDFD490C9F324db2098D2838C92644e7A54636c40`](https://testnet.bscscan.com/address/0xDFD490C9F324db2098D2838C92644e7A54636c40) |
| VeilPolicyEngine | [`0x9B171D2402c436a7695d27D240002CaB0ca43208`](https://testnet.bscscan.com/address/0x9B171D2402c436a7695d27D240002CaB0ca43208) |
| VeilApprovalManager | [`0xBcCBC2505F7A77A66CD024a5a33925f3bEDBcea6`](https://testnet.bscscan.com/address/0xBcCBC2505F7A77A66CD024a5a33925f3bEDBcea6) |
| VeilAuditRegistry | [`0x3047ab8c78a8BecE00f14eDF310009BE7D58a840`](https://testnet.bscscan.com/address/0x3047ab8c78a8BecE00f14eDF310009BE7D58a840) |
| VeilGrantManager | [`0x487b16e73F4B27e6576C1A7ec5E67f1e77cE4896`](https://testnet.bscscan.com/address/0x487b16e73F4B27e6576C1A7ec5E67f1e77cE4896) |
| VeilProcurementManager | [`0xe9b39172d5D6AAf7ba57F68DaC7498FEea1A3ecc`](https://testnet.bscscan.com/address/0xe9b39172d5D6AAf7ba57F68DaC7498FEea1A3ecc) |
| VeilPolicyGuard | [`0x0B6b47Fdf6e73f043c810944bC8dd78713c09Fb4`](https://testnet.bscscan.com/address/0x0B6b47Fdf6e73f043c810944bC8dd78713c09Fb4) |

**Seeded on-chain evidence** (encrypted 24-contributor payroll batch #1: budget verdict `true`, cap verdict `true`, settled in 3 HCU-safe chunks; grant #1 disbursed):

- Batch created: [`0xcf6e1a…fb38e1`](https://testnet.bscscan.com/tx/0xcf6e1ae2c850dda67d3284151340f3833e10bbd59fc8425bd503315b6ffb38e1)
- FHE policy verdict finalized: [`0xc798a9…84b95`](https://testnet.bscscan.com/tx/0xc798a9254111a82ce8995ca64595ec9e3f5fe9b2d081fc8d188a45b29f284b95)
- 2-of-2 approval request: [`0x866697…85c7f61`](https://testnet.bscscan.com/tx/0x866697976cf0f02d6dc1efa2230ef6f84a7ad9f8e71b7b02f1609873e85c7f61)
- Settlement final chunk (`SETTLED`): [`0xf3b0ad…665b91`](https://testnet.bscscan.com/tx/0xf3b0ad51de62cbaf196e9dc155c9ebf1cf1d487badd18877c94a639ad1665b91)
- Aggregate disclosure ACL grant: [`0xa4715d…0b6a44`](https://testnet.bscscan.com/tx/0xa4715dde6be9d0582a39b05ad860336aba0cf4e22b5567ddeaeb03a0150b6a44)
- Grant disbursed: [`0xcc20fb…083e38`](https://testnet.bscscan.com/tx/0xcc20fb1fd8a0dc8c4246e09fcbd7c9c27a00ce5213c7a26e385f5e2d60683e38)

> HCU note: Zama enforces a 5,000,000 sequential HCU depth cap per transaction on BSC testnet. `VeilPayrollManager.settleBatch` releases up to `SETTLE_CHUNK_SIZE = 8` entries per transaction; 24 entries settle across 3 transactions (`settledChunk1/2/3`), each under the limit. The live UI and seed script loop until all entries are released.

## Demo videos

| Video | Length | Watch | Download |
| --- | --- | --- | --- |
| **VEILORA — Pitch** | 2:52 | [veilora.aiazimara.com/videos/VEILORA-pitch.mp4](https://veilora.aiazimara.com/videos/VEILORA-pitch.mp4) | [GitHub release](https://github.com/BROCKUGANDA/veilora/releases/download/videos-2026-12-16/VEILORA-pitch.mp4) |
| **VEILORA — Product demo** | 2:35 | [veilora.aiazimara.com/videos/VEILORA-demo.mp4](https://veilora.aiazimara.com/videos/VEILORA-demo.mp4) | [GitHub release](https://github.com/BROCKUGANDA/veilora/releases/download/videos-2026-12-16/VEILORA-demo.mp4) |

Both are 1920×1080 / 30 fps H.264 + AAC (loudness-normalized to −16 LUFS, true peak −1 dB), rendered with HyperFrames from the real product screens and screen recording in `videos/veilora-pitch` and `videos/veilora-demo` (editable source projects; local Kokoro narration and bundled click/pop SFX, no music bed).

---

## Table of contents

1. [The central idea](#the-central-idea)
2. [At a glance](#at-a-glance)
3. [Build status: what is real, simulated, or pending](#build-status-what-is-real-simulated-or-pending)
4. [Product systems](#product-systems)
5. [Flagship: Confidential Policy Execution](#flagship-confidential-policy-execution)
6. [Architecture](#architecture)
7. [Smart contract suite](#smart-contract-suite)
8. [Server API & indexing](#server-api--indexing)
9. [Live mode (BNB Smart Chain testnet)](#live-mode-bnb-smart-chain-testnet)
10. [Sandbox mode & NOCTURNE design system](#sandbox-mode--nocturne-design-system)
11. [Privacy, disclosure & security model](#privacy-disclosure--security-model)
12. [Developer platform](#developer-platform)
13. [Quick start](#quick-start)
14. [Testing & verification](#testing--verification)
15. [Deployment & operations](#deployment--operations)
16. [Documentation map](#documentation-map)
17. [Roadmap & limitations](#roadmap--limitations)

---

## The central idea

A private payment hides a transaction amount. **Confidential financial operations** hide the sensitive information involved in making financial decisions while keeping the outcome verifiable:

- **Confidential payroll** — calculate, validate and settle compensation for 24 contributors without revealing any salary on-chain; prove the batch total is within an encrypted budget and every entry is within an encrypted cap.
- **Confidential grants** — verify a sealed allocation fits an encrypted program ceiling, collect 2-of-2 approval, then disburse from the treasury without publishing the allocation value.
- **Confidential procurement** — suppliers submit sealed bids; evaluation compares encrypted amounts; only the award is disclosed.
- **Confidential treasury** — encrypted balances, budgets, headroom checks and time-boxed ACL disclosure grants.
- **Policy-bound agents** — autonomous agents with on-chain mandates, spend limits, human approval gates and terminal revocation.
- **Intelligence & evidence** — every workflow emits verifiable evidence (handles, policy versions, approval decisions, verified transaction references) without leaking the confidential values.

That distinction — **privacy as an operational capability, not just a transaction feature** — is VEILORA's thesis.

---

## At a glance

| Area | Implementation |
| --- | --- |
| **Smart contracts** | 10 Solidity contracts on Hardhat 3 + `@fhevm/solidity@0.14.9` + `@fhevm/hardhat-plugin-v3` (Zama Protocol FHEVM v0.14). Compiled with solc 0.8.27, optimizer + viaIR + cancun, tested in the local FHEVM environment including HCU measurement, ABI export and Hardhat Ignition module. |
| **Contract tests** | `veilora/contracts/test/*.test.ts` — organization/roles, policy engine, approvals/expiry/duplicates, audits, confidential token, treasury, payroll flagship, grants, procurement, agent policy guard. |
| **Server API** | Next.js Route Handlers under `veilora/app/api`: SIWE auth (nonce/verify/session, HttpOnly cookie), SQLite persistence via Node `node:sqlite`, tenant-scoped RBAC matching the 9-role matrix, receipt/event/calldata verification (`verifyTx` + `decodeFunctionData`), idempotency keys, grants/treasury/payroll/evidence/approvals endpoints, API keys, HMAC webhooks, reorg-aware indexer, health. |
| **Live mode frontend** | `/live` + `/live/{payroll,treasury,approvals,grants,evidence,organization,developer}` — wagmi v2 + viem (injected wallet, BSC testnet 97), SIWE session, Zama SDK `@zama-fhe/sdk@3.9.2` client encryption, KMS-signed public decryption finalization, user-decryption ACL disclosure, verified server projection. |
| **Sandbox platform** | `/` landing, `/pricing`, `/signin`, `/signup`, `/upgrade`, `/command`, `/treasury`, `/payroll`, `/grants`, `/procurement`, `/agents`, `/intelligence`, `/activity`, `/approvals`, `/organization`, `/developer` — full NOCTURNE design system, custom SVG icon family, trefoil 3D emblem, command palette, RBAC, guided demo, versioned persistence. |
| **Tests & CI** | Vitest (server, domain, store slices, persistence schema, live helpers) · Playwright E2E · live HTTP smoke script · GitHub Actions workflow (contracts, web, E2E) · Dockerfile + docker-compose · docs set. |

---

## Build status: what is real, simulated, or pending

| Capability | Status | Evidence / Boundary |
| --- | --- | --- |
| fhEVM contracts (10) | **Real & compiled** | `veilora/contracts/contracts/`, Hardhat build artifacts, `lib/chain/abis.json`, tests in `contracts/test/`. |
| Contract deployment to BSC testnet | **Deployed & seeded** | `contracts/deployments/bscTestnet.json` (`status: "deployed"`, block 148862636, 10 contracts verified bytecode on-chain); `bscTestnet.evidence.json` records 24-entry encrypted payroll settlement + grant disbursement tx hashes. |
| Server API & SQLite persistence | **Real** | `veilora/app/api/**`, `veilora/lib/server/**`; verified by Vitest server tests + live smoke. |
| SIWE auth & RBAC | **Real (live API) / demo localStorage (sandbox)** | Live: `/api/auth/nonce|verify|session`, HttpOnly cookie, chain 97 binding. Sandbox: `lib/auth.tsx` demo session explicitly labeled. |
| Chain verification & indexing | **Real; live on BSC testnet** | `lib/server/chain.ts`, `lib/server/sync.ts`, `lib/server/indexer.ts` (3 confirmations, reorg handling). `/api/v1/health` reports `mode: live`, `deployment.status: deployed`, `rpc.ok: true` on chain 97. |
| Webhooks & API keys | **Real (server)** | HMAC-SHA256 signed deliveries, retries to 5 attempts, https-only URLs; `vlk_live_*` keys SHA-256 hashed, read-only scoped. |
| Live Zama SDK integration | **Real; broadcasting on BSC testnet** | `lib/live/zama.ts` (`ZamaSDK`, `bscTestnet` preset, `web()` relayer), `lib/live/useLive.ts`, live pages. Encryption/public decryption/user decryption all go through the real SDK and the deployed contracts. |
| Sandbox cryptography | **Simulated (labeled)** | AES-256-GCM via WebCrypto in `lib/simcrypto.ts`, `SIM_` prefix and `SIMULATION` badges everywhere. Never presented as FHE. |
| Sandbox settlement & balances | **Simulated (labeled)** | Deterministic `SIM_0x…` references and state machine timers; no fake transaction hashes. |
| Sandbox auth, trial & billing | **Simulated (labeled)** | Browser localStorage; `SIM_PAY_*` refs; no real Stripe or on-chain payment. |
| Live demo URL | **Published (on-chain live)** | https://veilora.aiazimara.com (sandbox platform) and https://veilora.aiazimara.com/live (LIVE mode, contracts deployed on BSC testnet chain 97). Hosted via a Cloudflare tunnel from the local production build; redeploy with Docker/managed hosting for durability. |

---

## Product systems

1. **Veil Treasury** (`/treasury`, `/live/treasury`) — encrypted record/budget, policy-bound operations, threshold approvals, headroom verdicts, disclosure ACL grants and prospective revocation.
2. **Veil Payroll** (`/payroll`, `/live/payroll`) — contributor directory, CSV import validation, encrypted batch creation, homomorphic budget/cap policy evaluation, 2-of-2 approvals, settlement, sealed evidence, unauthorized-decrypt denial path.
3. **Veil Grants** (`/grants`, `/live/grants`) — programs, sealed applications, encrypted allocations, ceiling verdicts, milestone gating, 2-of-2 disbursement.
4. **Veil Procurement** (`/procurement`) — RFQs, sealed vendor offers, weighted evaluation, award authorization, policy-scoped outcome disclosure. (Contract module `VeilProcurementManager` exists; live UI is roadmap.)
5. **Veil Agents** (`/agents`) — agent identities, mandates, capability envelopes, spend/transaction limits, human approval gates, terminal revocation. (Contract module `VeilPolicyGuard` exists; live UI is roadmap.)
6. **Veil Intelligence** (`/intelligence`, `/activity`, `/live/evidence`) — privacy-aware observability, disclosure ledger, security events, verified evidence export.

All modules share identity, organization, RBAC, policy, approval, confidentiality, evidence and execution layers.

---

## Flagship: Confidential Policy Execution

The same engine powers payroll and grants.

### Confidential payroll end-to-end

**Sandbox demonstration (`/payroll`):**
1. Create an organization (seeded Azimara workspace with 10 members across 9 roles, 24 contributors, $80,000 monthly budget).
2. Validate the December draft batch → `VALIDATING`.
3. Encrypt every compensation input client-side (simulated AES-GCM) → entries become `enc_*` references; UI shows only encrypted cells.
4. Policy engine evaluates encrypted budget total ≤ budget and every entry ≤ $6,000 cap → `READY_FOR_APPROVAL` or `FAILED` (never silently downgraded).
5. Request 2-of-2 officer approval; approvers with `act:approval.decide` decide; rejection cancels the batch atomically.
6. Execute settlement (`act:payroll.execute`) → `SUBMITTED → CONFIRMED → SETTLED` with budget debit and sealed evidence.
7. Attempt unauthorized decryption → denied, incident logged; masked JSON export contains references only.

**Live on-chain path (`/live/payroll`, when manifest is deployed):**
1. `VeilPayrollManager.setPolicy(encryptedBudget, encryptedCap)` — encrypted `euint64` values produced by the Zama SDK in the browser.
2. `createBatch(orgId, periodHash, recipients[], externalEuint64[] amounts, inputProof)` — contract computes `FHE.sum` and `FHE.le` verdicts (`budgetOk`, `capOk`) homomorphically and makes only those booleans publicly decryptable.
3. Client fetches KMS-signed clear values + proofs via `sdk.decryption.decryptPublicValues` → `finalizePolicyVerdict` verifies `FHE.checkSignatures` on-chain.
4. `requestBatchApproval` creates an on-chain 2-of-2 request (`VeilApprovalManager`); approver wallets holding `VEIL_APPROVER` call `decide(requestId, approve)`; server verifies each `DecisionRecorded` event.
5. Controller calls `settleBatch` → treasury releases each encrypted entry to recipients via `VeilConfidentialTreasury.release` → `VeilConfidentialToken.confidentialTransferFrom` (balances stay encrypted; transfers clamp to zero on insufficient balance).
6. `grantDisclosure(batchId, grantee)` grants ACL access to the aggregate total only. The grantee decrypts with `sdk.decryption.decryptValues` (wallet-signed permit). Others are blocked by `canUserDecryptTotal` and denials are verified/recorded server-side.

### Confidential grants (live)

`createProgram(encryptedCeiling)` → `requestGrant(encryptedAllocation)` (encrypted ceiling verdict + on-chain 2-of-2 request) → `finalizeCeilingVerdict` with KMS proof → approvals → `disburseGrant` from the confidential treasury.

---

## Architecture

```mermaid
flowchart TB
  subgraph Client["Presentation"]
    SB["Sandbox app — NOCTURNE UI<br/>/command /payroll /treasury /grants ..."]
    LV["Live app — /live/*<br/>wagmi + SIWE + Zama SDK"]
  end

  subgraph API["Next.js server (vercel-style Route Handlers)"]
    AUTH["SIWE auth<br/>/api/auth/*"]
    V1["Verified API /api/v1/*<br/>RBAC · idempotency · tenant scope"]
    SYNC["Receipt + event + calldata verification<br/>lib/server/chain.ts · sync.ts"]
    IDX["Reorg-aware indexer<br/>(3 confirmations)"]
    WH["HMAC webhooks + retries"]
    DB[("SQLite / node:sqlite<br/>lib/server/schema.ts")]
  end

  subgraph Chain["BNB Smart Chain testnet (97)"]
    REG["VeilOrganizationRegistry"]
    POL["VeilPolicyEngine"]
    PAY["VeilPayrollManager"]
    TR["VeilConfidentialTreasury"]
    TOK["VeilConfidentialToken"]
    GR["VeilGrantManager"]
    PR["VeilProcurementManager"]
    AP["VeilApprovalManager"]
    AU["VeilAuditRegistry"]
    PG["VeilPolicyGuard"]
  end

  subgraph Zama["Zama Protocol FHEVM v0.14"]
    REL["Hosted testnet relayer + KMS<br/>(@zama-fhe/sdk 3.9.2)"]
  end

  SB -->|localStorage v2| SB
  LV -->|"encrypted inputs / public & user decrypt"| REL
  LV -->|"signed txs"| Chain
  LV -->|"session cookie + Idempotency-Key"| AUTH
  LV --> V1
  AUTH --> DB
  V1 --> DB
  V1 --> SYNC
  SYNC -->|"eth_getTransactionReceipt · logs · calldata · eth_call"| Chain
  IDX --> Chain
  IDX --> DB
  IDX --> WH
  Chain --- REL
```

### Repository layout

```text
C:\VEILORA\
+- README.md                       ← this document
+- .github/workflows/ci.yml        ← contracts + web + E2E CI
+- veilora/                        ← Next.js 15 / React 19 / TypeScript strict app
|  +- app/
|  |  +- (app)/                    ← sandbox workspace (11 modules)
|  |  +- (live)/live/              ← live mode pages (8 routes)
|  |  +- api/auth/                 ← SIWE nonce/verify/session
|  |  +- api/v1/                   ← verified REST API routes
|  |  +- api/contracts/            ← contract explorer source endpoint
|  |  +- landing / pricing / signin / signup / upgrade
|  +- components/                  ← NOCTURNE UI kit, AppShell, icons, charts, KnotCanvas, live shell
|  +- lib/
|  |  +- chain/                    ← generated ABIs, deployment manifest, role hashes
|  |  +- domain/                   ← pure payroll/grants/procurement/treasury/state-machine
|  |  +- live/                     ← wagmi config, Zama SDK factory, SIWE provider, live hook, API client
|  |  +- server/                   ← SQLite schema/repo, auth/authz, chain verification, sync, indexer, webhooks, api helpers
|  |  +- store/                    ← provider + schema + slices + action context
|  |  +- auth.tsx · rbac.ts · hardening.ts · simcrypto.ts · fhevm.ts · types.ts · data.ts · format.ts · mode.ts
|  +- contracts/                   ← Hardhat 3 + Zama FHEVM v0.14 workspace
|  |  +- contracts/                ← 10 Solidity contracts
|  |  +- test/                     ← 9 test files
|  |  +- ignition/modules/Veilora.ts
|  |  +- scripts/                  ← export-abis, seed-demo, write-deployment
|  |  +- deployments/bscTestnet.json
|  +- tests/                       ← vitest (server/domain/store/live) + Playwright e2e
|  +- scripts/live-smoke.mjs
|  +- docs/                        ← architecture, privacy/threat model, live deployment, API, operations
|  +- Dockerfile · docker-compose.yml · playwright.config.ts · vitest.config.ts · .env.example
+- upload/ · download/ · tool-results/   ← original hackathon brief and session artifacts
```

---

## Smart contract suite

`veilora/contracts/contracts/` — Solidity 0.8.27, imports `FHE`, `euint64`, `ebool`, `externalEuint64` from `@fhevm/solidity/lib/FHE.sol`, inherits `ZamaMultiChainConfig`.

| Contract | Responsibility | Encrypted state |
| --- | --- | --- |
| `VeilOrganizationRegistry` | Org identity, ownership, role hashes, pause, ownership transfer | — |
| `VeilPolicyEngine` | Immutable versioned policy registry (`registerPolicyVersion`, `setPolicyActive`, `requireActive`) | — |
| `VeilApprovalManager` | 2-of-N requests, decide, expiry, duplicate-request prevention, `isApproved` | — |
| `VeilAuditRegistry` | Writer-gated append-only on-chain evidence | — |
| `VeilConfidentialToken` | Demo settlement asset `vcUSD` (2 decimals) with module-gated transfers | `euint64` balances |
| `VeilConfidentialTreasury` | Encrypted record/budget, fund, release, withdrawals, headroom, ACL disclosure | `euint64`, `ebool` |
| `VeilPayrollManager` | Flagship payroll: encrypted entries → FHE sum/budget/cap verdict → KMS finalize → 2-of-2 → settle → aggregate-only disclosure | `euint64[]`, `euint64`, `ebool` |
| `VeilGrantManager` | Program ceiling, sealed allocation, ceiling verdict, approvals, disburse | `euint64`, `ebool` |
| `VeilProcurementManager` | Sealed bids, homomorphic lowest bid, finalize winner, optional amount disclosure | `euint64[]`, encrypted best |
| `VeilPolicyGuard` | Agent mandates: status/expiry/action checks, encrypted preauth, one-time consume, spend tracking | `euint64`, `ebool` |

Key cryptographic properties:
- Inputs are `externalEuint64` handles bound to chain + contract + sender with ZK input proofs, converted by `FHE.fromExternal`.
- Policy verdicts are public booleans finalized only with KMS signatures verified by `FHE.checkSignatures`; amounts remain encrypted handles.
- Contract-to-contract encrypted values use `FHE.allowTransient` (payroll → treasury → token).
- Settlement clamps to zero on insufficient encrypted balance and never reverts with balance information.
- `grantDisclosure` calls `FHE.allow` and emits `DisclosureGranted`; expiry/revocation is documented as prospective governance metadata only.
- `contracts/README.md` documents the full stack, design notes, commands and deployment. Deployment is reproducible via Hardhat Ignition (`ignition/modules/Veilora.ts`) + `scripts/write-deployment.ts` (which verifies on-chain bytecode before marking the manifest `deployed`).

Run contract verification:

```bash
cd veilora/contracts
npm test          # Hardhat 3 + local FHEVM test suite
npm run build     # compile + export ABIs to ../lib/chain/abis.json
```

---

## Server API & indexing

Everything lives in `veilora/app/api` + `veilora/lib/server`; the full endpoint reference is `veilora/docs/api.md`.

- **Auth**: `GET /api/auth/nonce?address=` → `{ nonce, message, expiresAt }`; `POST /api/auth/verify { message, signature }` verifies SIWE (domain, chain 97, nonce consumption, EIP-191 signature) and sets an 8h HttpOnly `veilora_session` cookie; `GET/DELETE /api/auth/session`.
- **RBAC + tenant isolation**: `resolveAuth` handles session cookies or `Authorization: Bearer vlk_live_…` keys (read-only, scoped, 60 req/min). Member roles map to the shared `Perm` taxonomy in `lib/rbac.ts`. Every query is scoped by `org_id`; cross-org access fails closed.
- **Verified sync**: mutating endpoints require a `txHash`, verify the receipt and expected event (`verifyTx`), validate event args, and for `POST /api/v1/payroll/batches` decode the transaction calldata to cross-check `orgId`, period hash, recipient order and encrypted input count. Client-supplied state is never trusted.
- **Idempotency**: `withIdempotency` requires `Idempotency-Key` (8–128 chars); same key + same body replays stored response; different body returns `409 idempotency_conflict`.
- **Indexer**: 3-confirmation depth, cursor persistence, reorg-aware log reconciliation, marks batches `SETTLED` only after confirmations; run via `POST /api/v1/indexer/sync` (session or `x-cron-secret`).
- **Webhooks**: HMAC-SHA256 (`X-Veilora-Signature`), https-only URLs, bounded retries up to 5 attempts, delivery records, idempotent consumer contract.
- **Database**: SQLite (`node:sqlite`, WAL mode) at `VEILORA_DB_PATH` (default `.data/veilora.db`). Schema in `lib/server/schema.ts`; repository in `lib/server/repo.ts`.
- **Response envelope**: `{ data, sim: false }` / `{ error: { code, message } }` with a typed error taxonomy (`unauthenticated`, `forbidden`, `disclosure_denied`, `not_found`, `idempotency_conflict`, `validation_error`, `rate_limited`, `rpc_degraded`, …).
- **Health**: `GET /api/v1/health` → mode, deployment manifest summary, DB status, RPC reachability, last indexed block.

---

## Live mode (BNB Smart Chain testnet)

Routes: `/live` (onboarding, health, snapshot), `/live/payroll`, `/live/treasury`, `/live/approvals`, `/live/grants`, `/live/evidence`, `/live/organization`, `/live/developer`.

Stack: **wagmi v2** (injected connector, BSC testnet 97) + **viem** writes/reads + **SIWE** cookie sessions + **@zama-fhe/sdk 3.9.2** (`bscTestnet` chain preset, `web()` relayer).

- `lib/live/wagmi.ts` — chain config using `NEXT_PUBLIC_BSC_TESTNET_RPC_URL`.
- `lib/live/LiveAuth.tsx` — providers + session context (connect, chain switch, SIWE sign-in, org select, sign-out).
- `lib/live/zama.ts` — `createZamaSdk(publicClient, walletClient)` with `createConfig` + `web()` relayer; `encryptInputs`.
- `lib/live/useLive.ts` — `writeContract` (waits for receipt, rejects reverted), `readContract`, `encrypt`, `decryptPublic`, `decryptUser`, `canTransact`.
- `lib/live/chain.ts` — bytes32 label hashing (`keccak256(stringToBytes(label))` matching contract period hashes), USD↔vcUSD units conversion, explorer links, manifest lookup.

**Honest gating**: `IS_LIVE = NEXT_PUBLIC_VEILORA_MODE === "live" && DEPLOYMENT.status === "deployed"`. The manifest is deployed and the live build runs with `NEXT_PUBLIC_VEILORA_MODE=live`; `/api/v1/health` reports `mode: live` and `deployment.status: deployed`. Re-deploy using `veilora/docs/live-deployment.md` whenever contracts change.

Live feature coverage: organization registration and role grants (verified events), payroll policy setup/encryption/policy verdict/approval request/settlement/disclosure/authorized decrypt/recorded denial, approvals queue decisions, treasury budget/funding/headroom/ACL disclosure, grant program/allocation/verdict/disbursement, evidence browser with filters+pagination+export+indexer sync, developer API keys and webhooks.

---

## Sandbox mode & NOCTURNE design system

The sandbox is a complete product demonstration in the browser (no server dependency) used to show the full operational UX and state machines.

- **Design language — NOCTURNE**: Void `#08090D`, Obsidian `#11131B`, Graphite `#202331`, Slate `#777C91`, Amethyst `#8B5CF6`, Iris `#B9A0FF`, Silver `#D6D9E5`, Verified `#40D9B1`; Space Grotesk display, Inter UI, IBM Plex Mono technical; all tokens as CSS variables in `app/globals.css`.
- **Brand & icons**: original interwoven three-ribbon emblem (`app/icon.svg`, `components/Icons.tsx` `VeilGlyph` / `VeilMark`), custom icon family (`IconTreasury`, `IconPayroll`, `IconGrants`, `IconProcurement`, `IconAgents`, `IconIntelligence`, `IconApproval`, `IconDisclosure`, `IconProof`, `IconBoundary`, `IconEvidence`, `IconIncident`, …), trefoil canvas renderer (`components/KnotCanvas.tsx`) with `prefers-reduced-motion` / low-power fallback and privacy veil mode.
- **App shell**: collapsible sidebar, org switcher, network badge, wallet control, ⌘K command palette with keyboard navigation and listbox semantics, notifications, security center, profile/preferences (motion, sound, haptics, compact density, privacy veil), mobile bottom navigation, skip link.
- **Modules**: Command Center, Treasury, Payroll Studio, Grants, Procurement, Agents, Privacy Observatory, Activity & Evidence, Approvals (bulk decisions with hold-to-confirm, delegations, rejection reasons), Organization (role matrix, members, pause, reset, last-owner protection), Developer (API reference, contract explorer, API keys, webhooks, request playground). Every module has loading/empty/error/disabled states via shared components (`components/ui.tsx`).
- **State & persistence**: `lib/store` is refactored into pure, unit-testable slices depending only on `ActionCtx` (`lib/store/actions/*`), pure domain helpers (`lib/domain/*`), and a versioned persistence schema (`veilora.workspace.v2`) with corrupt-safe validation and cross-tab sync. Legacy v1 state is discarded cleanly.
- **RBAC**: 9 roles, 30 permission keys, route allow-lists and per-role rationales (`lib/rbac.ts`); `RouteGuard` renders an explanatory access-denied panel; `Permitted` gates individual actions; all slice actions re-check permissions and log `action.denied` on denial.
- **Hardening**: strict 12-state operation machine, same-state rejected, forward-only settlement timers cancelled on unmount/reset, approval expiry swept (30s + focus) and enforced on decision attempt, emergency pause blocks every financial action, last active owner cannot be removed/demoted, revocation of agents is terminal, invalid/negative/duplicate inputs rejected, audit capped at 500 / notifications 60 / toasts 4, clipboard fallback, idempotency keys, explicit failure states (`FAILED`, `EXPIRED`, `CANCELLED`).

---

## Privacy, disclosure & security model

Full detail: `veilora/docs/privacy-and-threat-model.md` and `veilora/docs/architecture.md`.

| Information | Live (deployed fhEVM) | Sandbox | Public / residual leakage |
| --- | --- | --- | --- |
| Compensation amounts, payroll total | `euint64` ciphertext; ACL-gated total | AES-GCM simulation, `enc_*` refs | Entry count, recipients, timing; verdict booleans |
| Budgets & caps | Encrypted `euint64` policy | Simulated policy check | Policy id/version, handles; pass/fail booleans are intentionally public |
| Treasury record/budget | `euint64`; owner ACL, grantee via `FHE.allow` | Sealed reference + disclosure grants | Has-budget flag, headroom boolean via KMS proof |
| Grants ceiling / allocation | `euint64`, ceiling verdict public after KMS finalize | Encrypted refs | Program/recipient existence, within-ceiling boolean |
| Sealed bids | `euint64` bids; lowest bid homomorphic | `enc_bid_*` refs | Bidder addresses, bid count, winner index, optional winning amount |
| Approvals | On-chain events, approver addresses | Local state + audit | Fully public (accountability) |
| Wallet addresses, timing, gas, tx graph | Public on-chain | n/a | Documented limitation; not hidden by FHE |

**Disclosure governance**
- On-chain roles are separate from server RBAC; application RBAC never substitutes for cryptographic ACL.
- Decryption paths: public decryption only for explicitly public verdicts (KMS-signed, verified on-chain); user decryption only for `FHE.allow` grantees; denials checked via `canUserDecryptTotal` and recorded.
- **No retroactive revocation**: ACL grants are persistent on-chain; expiry/revocation ledger entries are prospective governance metadata only. Already-decrypted information cannot be recalled.
- 2-of-2 approvals use `VeilApprovalManager`; requests expire (72h); duplicate decisions and duplicate pending requests are rejected; expiry invalidates authorization.
- Threat model covers: forged tx hashes, unauthorized decryption, replay/duplicate execution, cross-tenant access, compromised org admin/insiders, metadata analysis, compromised agents, RPC outage/reorg, frontend tampering, webhook spoofing, malformed encrypted inputs, emergency pause, secret leakage.
- API keys are SHA-256 hashed, read-only and scoped; session tokens are HttpOnly cookies hashed in DB; no private keys in the database; `.env` files and SQLite data are gitignored.

---

## Developer platform

- **REST API v1** — documented in `veilora/docs/api.md`; routes under `/api/v1`; consistent envelope and error codes; rate limiting; idempotency.
- **API keys** — `vlk_live_…`, shown once, scoped (`payroll:read`, `treasury:read`, `evidence:read`, `webhooks:write`), revocable; management UI at `/live/developer` (live) and sandbox demo UI at `/developer`.
- **Webhooks** — subscription events (`payroll.batch.created`, `payroll.policy.verdict`, `approval.requested`, `approval.decided`, `payroll.batch.confirmed`, `disclosure.granted`, `payroll.decryption_denied`, `grant.*`, `webhook.test`); HMAC-SHA256 signature; test delivery; bounded retries; delivery records.
- **Contract explorer** — `/developer` lists the real Solidity sources + tests via `/api/contracts` (read from disk, no duplicated snippets).
- **SDK design target** — typed client layers (wallet / encryption / application API / contract interactions); live client modules in `lib/live/*` are the reference implementation of those seams. A published npm `@veilora/sdk` package is future work.

---

## Quick start

### Prerequisites

- Node.js ≥ 22.23.4 (Hardhat 3 + `node:sqlite`), npm.
- No database, Redis or external service is required for sandbox mode or local server API.

### Run the web app (sandbox + live on BSC testnet + API)

```bash
cd veilora
cp .env.example .env.local   # optional; defaults are sandbox mode + local SQLite
npm install
npm run dev                  # http://localhost:3000
```

Routes:
- `/` — landing + product story
- `/signin` — demo identity sign-in → `/command`
- `/payroll` — flagship confidential payroll demo
- `/live` — live-mode onboarding, deployment health, deployed contract addresses and seeded on-chain evidence
- `/api/v1/health` — API health JSON

### Run contracts tests

```bash
cd veilora/contracts
npm install
npm test
npm run build
```

### Sandbox guided walkthrough (judging sequence)

1. `/signin` → choose **Elena Marsh (Organization owner)** or click **Start free trial**.
2. `/payroll` → click **Run guided demo** (or step Validate → Encrypt inputs → Request approval → Execute settlement).
3. Watch: encrypted inputs (no plaintext salaries) → encrypted policy evaluation → 2-of-2 approvals → `SUBMITTED → CONFIRMED → SETTLED` → sealed evidence.
4. Click **Attempt unauthorized decryption** → denial toast + security incident in audit trail.
5. Switch persona (profile avatar → Switch demo identity) to an Approver, Auditor or Contributor to observe RBAC scoping; `/treasury`, `/grants`, `/procurement`, `/agents`, `/organization` cover the remaining modules.
6. Open `/live` to see the real Zama SDK / wagmi integration and live API readiness panel.

---

## Testing & verification

| Check | Command | Scope |
| --- | --- | --- |
| Typecheck | `cd veilora && npm run typecheck` | strict TypeScript over app, components, lib, tests, e2e specs |
| Web unit/integration | `cd veilora && npm test` | Vitest: 42 tests — server (SQLite, SIWE, chain verification, indexer, webhooks), domain helpers, persistence schema, live helpers, store slice workflows |
| Contracts | `cd veilora/contracts && npm test` | Hardhat 3 + FHEVM local suite (contract state machines, FHE verdicts, HCU measurement, adversarial reverts) |
| Contracts build | `cd veilora/contracts && npm run build` | compile + ABI export |
| Build | `cd veilora && npm run build` | Next.js production build |
| E2E | `cd veilora && npm run test:e2e` | Playwright Chromium: landing→live preview; sign-in→payroll validate/encrypt→reload persistence; RBAC denial/success |
| Live smoke | `cd veilora && npm run smoke:live [baseUrl]` | health, 401 unauth, SIWE nonce validation, malformed verify rejection, `/live` + `/` render |
| All web checks | `cd veilora && npm run check` | typecheck + vitest |

CI workflow `.github/workflows/ci.yml` runs contracts, web (typecheck + tests + build + live smoke), and Playwright E2E.

---

## Deployment & operations

- **Docker**: `veilora/Dockerfile` (multi-stage, non-root, healthcheck) + `veilora/docker-compose.yml` with persistent SQLite volume `/data`. `docker compose up --build` serves on `:3000`.
- **Environment**: copy `veilora/.env.example`; production needs `VEILORA_DB_PATH`, RPC URL; set `NEXT_PUBLIC_VEILORA_MODE=live` (build-time) only after the deployment manifest is `deployed`.
- **Contracts**: follow `veilora/docs/live-deployment.md` (`npm run build` → Hardhat Ignition deploy → `npm run write-deployment:bsc` verifies bytecode before marking manifest `deployed`; optional `npm run seed:bsc`).
- **Indexer**: schedule `POST /api/v1/indexer/sync` with `x-cron-secret: $VEILORA_CRON_SECRET` (or run from a session).
- **Incident response**: documented in `veilora/docs/operations.md` (pause, key rotation, disclosure revocation, RPC/indexer recovery, webhook DLQ, DB restore).

---

## Documentation map

- `README.md` — flagship overview, status, quick start (this document)
- `veilora/README.md` — app-level guide (sandbox + live + API + tests)
- `veilora/docs/architecture.md` — runtime modes, contracts, server API, live client, sandbox store/domain architecture
- `veilora/docs/privacy-and-threat-model.md` — confidentiality matrix, honest leakage boundary, disclosure governance, threat model, failure engineering
- `veilora/docs/live-deployment.md` — contract deployment, env config, verified live flows, indexer/webhooks, Docker, limitations
- `veilora/docs/api.md` — v1 REST reference, auth, idempotency, webhook signatures
- `veilora/docs/operations.md` — test matrix, deployment, observability, incident response, known gaps
- `veilora/contracts/README.md` — contract stack, cryptographic design notes, commands, deployment
- In-app: `/developer` (sandbox API reference, error model, contract explorer), `/live/developer` (live manifest + keys + webhooks)

---

## Roadmap & limitations

**Ready for hackathon judging**
- Working sandbox flagship workflow with honest labeling and full evidence trail.
- Production-oriented contract suite compiled and tested on the real Zama FHEVM v0.14 toolchain.
- Real server API with SIWE, RBAC, verified-event projection, idempotency, indexer, webhooks and SQLite tenancy.
- Deployed live-mode client wired to the Zama SDK and wagmi on BSC testnet chain 97, with verified receipts, 2-of-2 approvals, FHE verdicts and seeded 24-entry payroll + grant evidence.

**Next steps (explicitly not complete)**
1. Collect broader external wallet testing on BSC testnet (the deployed fleet already serves https://veilora.aiazimara.com/live) and record fresh wallet transactions against the live manifest.
2. Live UI for procurement and agents (contracts exist; sandbox UI exists).
3. Publish `@veilora/sdk` and OpenAPI spec; add multi-instance rate limiting (Redis) and PostgreSQL for horizontal scale.
4. External security audit + multisig ownership + upgrade/migration procedure before mainnet.
5. Additional privacy infrastructure for public metadata (stealth recipients / timing privacy); explicitly out of scope today.
6. Name/domain/trademark clearance for VEILORA branding (currently a creative direction).

**Disclaimers**
- Contracts are unaudited; testnet only; no real funds.
- Sandbox cryptography is simulated with WebCrypto AES-256-GCM — not homomorphic encryption — and every simulated surface is labeled.
- No live application URL or deployed contract address is claimed in this repository.
- Pricing shown in the app is illustrative for market validation, not established rates.
