# VEILORA — Web Application, Server API & Live Mode

This directory contains the VEILORA **Next.js 15 / React 19 / TypeScript** application, the **server API** (SIWE auth, SQLite persistence, verified chain-event projection, indexer, webhooks) and the **Zama FHEVM Hardhat 3 contract workspace** (`contracts/`).

The flagship project overview is in [`../README.md`](../README.md). Detailed docs:

- [`docs/architecture.md`](docs/architecture.md) — runtime modes, contracts, server, live client, sandbox store/domain
- [`docs/privacy-and-threat-model.md`](docs/privacy-and-threat-model.md) — confidentiality matrix, leakage boundary, threat model
- [`docs/live-deployment.md`](docs/live-deployment.md) — BSC testnet contract deployment + live mode bring-up
- [`docs/api.md`](docs/api.md) — REST API v1 reference
- [`docs/operations.md`](docs/operations.md) — testing, observability, incident response, known gaps
- [`contracts/README.md`](contracts/README.md) — contract suite details

## Two runtime modes

| Mode | Routes | State | Cryptography / Chain |
| --- | --- | --- | --- |
| **Sandbox** (default) | `/`, `/command`, `/payroll`, `/treasury`, `/grants`, `/procurement`, `/agents`, `/intelligence`, `/activity`, `/approvals`, `/organization`, `/developer`, auth/pricing flows | Browser `localStorage` (`veilora.workspace.v2`), demo auth/billing explicitly simulated | AES-256-GCM WebCrypto simulation; `SIM_` references; **not** FHE |
| **Live** (`/live/*`) | `/live`, `/live/payroll`, `/live/treasury`, `/live/approvals`, `/live/grants`, `/live/evidence`, `/live/organization`, `/live/developer` | Server SQLite (`VEILORA_DB_PATH`) + verified BSC testnet events | Real `@zama-fhe/sdk@3.9.2` client encryption/decryption, wagmi v2 + viem, fhEVM v0.14 contracts |

`IS_LIVE` requires **both** `NEXT_PUBLIC_VEILORA_MODE=live` and `contracts/deployments/bscTestnet.json` with `status: "deployed"`. The manifest in this repository is **deployed** on BSC testnet chain 97 (10 contracts, seeded 24-entry encrypted payroll + grant evidence); `/live` is on-chain live and `/api/v1/health` reports `mode: live`, `deployment.status: deployed`, `rpc.ok: true`.

## Commands

```bash
cd veilora
cp .env.example .env.local     # optional; defaults: sandbox mode, ./.data/veilora.db
npm install
npm run dev                    # http://localhost:3000
npm run typecheck              # strict TypeScript
npm test                       # Vitest: server, domain, store slices, schema, live helpers
npm run build                  # production build
npm run start                  # production server on :3000
npm run test:e2e               # Playwright Chromium E2E (auto-starts dev server)
npm run smoke:live             # HTTP smoke against BASE_URL / http://127.0.0.1:3000
```

## Contracts

```bash
cd contracts
npm install
npm test                       # Hardhat 3 + local Zama FHEVM v0.14 test suite
npm run build                  # compile + export ABIs into ../lib/chain/abis.json
# Deployment (see docs/live-deployment.md):
#   npx hardhat ignition deploy --profile production --network bscTestnet ignition/modules/Veilora.ts
#   npm run write-deployment:bsc   # verifies bytecode on RPC → deployments/bscTestnet.json status=deployed
```

## What is implemented here

**Sandbox**
- Landing page, pricing, demo sign-in/sign-up/upgrade gate; complete app shell (sidebar, org/network switchers, ⌘K palette with keyboard + ARIA listbox, notifications, security center, preferences, privacy veil, mobile nav).
- 11 workspace modules built on the NOCTURNE design system (CSS tokens, Space Grotesk/Inter/IBM Plex Mono, custom icon family, trefoil canvas emblem with reduced-motion fallback).
- Refactored store: pure action slices (`lib/store/actions/*`), pure domain helpers (`lib/domain/*` — CSV parsing, 12-state machine, grants/milestone gating, procurement scoring, treasury health), versioned v2 persistence schema with validation and legacy-v1 discard, cross-tab sync, native approval expiry sweep, RBAC (9 roles, 30 permission keys, route allow-lists) and hardening fixes (last-owner protection, terminal agent revocation, mid-flight pause cancel, lost-update safety, approval-expiry guard on decision attempt).

**Server (`app/api`, `lib/server`)**
- SIWE auth (`/api/auth/nonce|verify|session`), HttpOnly session cookie, SQLite via `node:sqlite` (WAL, FKs).
- Verified-event route handlers under `/api/v1` (organizations, payroll batches/policy verdict/approval request/decisions/execution/disclosures/denial, approvals, treasury assets + disclosures, grants programs/allocations/verdict/execution, evidence events, API keys, webhooks, indexer sync, health).
- Receipt + event + calldata verification (`lib/server/chain.ts`, `lib/server/sync.ts`), idempotency keys, tenant isolation, read-only scoped API keys, HMAC-signed webhooks with bounded retries, reorg-aware 3-confirmation indexer.

**Live client (`lib/live`, `app/(live)/live`)**
- wagmi config for BSC testnet (97), live auth provider (connect wallet, chain switch, SIWE sign-in, org switch, sign-out), Zama SDK factory (`bscTestnet` chain preset + `web()` relayer), unified `useLive()` hook (viem writes with receipt checks, Zama encrypt, public decrypt, user decrypt).
- Pages implementing the live workflows listed above against the deployed BSC testnet contracts; chunked payroll settlement (`SETTLE_CHUNK_SIZE = 8`) stays under Zama's 5M HCU per-tx depth limit.

**Infrastructure & QA**
- `Dockerfile`, `docker-compose.yml`, `.env.example`, `playwright.config.ts`, `tests/` (Vitest + Playwright), `scripts/live-smoke.mjs`, CI workflow at `../.github/workflows/ci.yml`.

## Honest boundaries (do not skip)

- Contracts are deployed on BSC testnet chain 97; `contracts/deployments/bscTestnet.json` records all 10 verified addresses and `contracts/deployments/bscTestnet.evidence.json` records the seeded payroll/grant transaction hashes.
- Sandbox cryptography (`lib/simcrypto.ts`) is AES-256-GCM via WebCrypto, **not homomorphic**. `SIM_` refs and SIM badges are used everywhere; never treat sandbox evidence as on-chain proof.
- Public metadata (wallet addresses, timing, gas, entry counts, verdict booleans) is visible on-chain by design. See the privacy/threat model.
- ACL disclosure grants are persistent on-chain; expiry/revocation in the governance ledger is prospective only.
