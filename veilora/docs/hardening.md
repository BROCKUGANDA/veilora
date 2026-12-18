# VEILORA Hardening Pass — Phases 1–6

Baseline before this pass: TypeScript strict, Vitest 42/42, production build, BSC-testnet
deployment (10 contracts) all green. This pass preserved that behavior and added the
controls below. Sandbox cryptography remains AES-256-GCM simulation (never FHE);
live mode remains real Zama fhEVM v0.14 on BSC testnet.

## Phase 1 — Security

| Control | Where | Notes |
| --- | --- | --- |
| Global security headers (CSP, HSTS, nosniff, DENY framing, referrer/permissions policy) | `lib/server/security.ts`, applied in `middleware.ts` to every response incl. 404/redirect | CSP allows `'unsafe-inline'` scripts/styles (Next.js requirement) but no external script origins; `connect-src https:/wss:` covers BSC RPC and the Zama relayer. |
| CSRF / same-origin check | `assertSameOrigin` in `lib/server/api.ts`, enforced by the shared `route()` wrapper | Mutating methods with a cross-origin `Origin` (or `Referer` fallback) are refused with 403. Bearer/API-key requests (custom header, not ambient cookies) are exempt; requests with no `Origin` (server-to-server) are allowed. |
| Body-size limits | `route()` (declared `Content-Length`) + `readJson`/`readBody` (actual bytes) | 1 MB cap → 413 `validation_error`. |
| Stronger validators | `lib/server/api.ts` | `requireAddress` now checksummed via viem; new `requireInt`, `requireEnum`, `optionalString`. |
| Session revocation | `revokeAllSessionsForWallet` (`lib/server/auth.ts`, `repo.ts`) | Compromise response: sign a wallet out everywhere; pair with on-chain org pause (see operations.md). |
| Tenant-isolation audit | All `*AnyOrg` repo helpers are used **only** by the chain-event indexer (`lib/server/indexer.ts`), keyed by globally unique on-chain IDs; every user-facing handler goes through org-scoped getters + `requireOrgSession`/`resolveAuth`. Covered by new tests in `tests/server/security.test.ts`. | No user input reaches the `AnyOrg` helpers. |
| Secret hygiene | CI secret-scan step (`.github/workflows/ci.yml`); `.env*.local` remains git-ignored | Scans tracked files for private-key headers and live API-key shapes. |

## Phase 2 — Reliability & operations

- **DB integrity on demand**: `checkDbIntegrity()` (`PRAGMA integrity_check`), `checkpointDb()`,
  `backupDbTo()` (online `VACUUM INTO`) in `lib/server/db.ts`; `PRAGMA synchronous=FULL` on open.
- **Backup script**: `npm run backup:db` (`scripts/backup-db.mjs`) — integrity-checks the source,
  refuses to overwrite, writes to `./.data/backups/veilora-<timestamp>.db`. Restore: stop the
  server, copy the backup over `VEILORA_DB_PATH`, restart, then `POST /api/v1/indexer/sync`.
- **Health endpoint**: reports DB integrity status and `indexerLagBlocks` (RPC head − last indexed).
- **Error boundaries**: `app/error.tsx`, `app/(app)/error.tsx`, `app/(live)/error.tsx`,
  `app/global-error.tsx` — a failing module no longer crashes the shell, and live-mode failures
  never imply settlement. Workspace `loading.tsx` announces busy state to assistive tech.

## Phase 3 — Code quality

- **ESLint (flat config)** added (`eslint.config.mjs`, `npm run lint`), wired into CI.
  Baseline at introduction: **0 errors, 23 warnings** (unused imports/vars, exhaustive-deps,
  console in the logger). Graduated rules: compiler-oriented React-hooks rules
  (`refs`, `set-state-in-effect`, `purity`, `immutability`) are off with documented rationale;
  `exhaustive-deps` and `rules-of-hooks` stay on.
- **Real bug fixed by lint**: conditional `useMemo` after early return in
  `app/(app)/grants/page.tsx` and `app/(app)/procurement/page.tsx` (hooks hoisted above the
  early return with empty-state guards).
- New code is fully typed (security helpers, validators); remaining `any` warnings are tracked
  by the lint baseline above rather than hidden.

## Phase 4 — UX / accessibility polish

- Skip link (“Skip to main content”) with visible-on-focus styling in `app/layout.tsx`/`globals.css`.
- `prefers-reduced-motion` now also neutralizes smooth scrolling.
- Existing NOCTURNE focus-ring tokens and reduced-motion handling retained; error/loading states
  added in Phase 2 use semantic `role="alert"`/`role="status"` landmarks.

## Phase 5 — Tests

`tests/server/security.test.ts` (6 tests): security-header definitions, CSRF allow/deny matrix
(same-origin, no-origin, cross-origin, Bearer exemption, GET exemption), oversized-body rejection,
cross-tenant `resolveAuth` refusal, wallet-wide session revocation, and DB
integrity + backup/restore round-trip.

## Phase 6 — Verification

Gate (all must pass): `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`,
Playwright E2E (CI), and `npm run smoke:live` against a running server. Contract suite unchanged:
`cd contracts && npm test`.

## Residual known gaps (unchanged by this pass)

- Contracts are unaudited; do not deploy to mainnet without audit + multisig ownership.
- SQLite is single-node; PostgreSQL migration required for horizontal scale.
- CSP still permits `'unsafe-inline'` for scripts/styles (Next.js constraint) — nonce-based CSP
  is future work.
- Rate limiting is DB-backed per instance; multi-instance deployments need a shared store.
- Sandbox mode remains an explicit simulation; never present it as on-chain proof.
