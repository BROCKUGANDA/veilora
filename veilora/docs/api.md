# VEILORA HTTP API Reference (v1)

Base URL: same origin (`/api`). All responses use:

- Success: `{ "data": <payload>, "sim": false }`
- Error: `{ "error": { "code": "<taxonomy>", "message": "..." } }` with HTTP status.

Error codes: `unauthenticated` (401), `forbidden` (403), `disclosure_denied` (403), `not_found` (404), `idempotency_conflict` (409), `policy_version_mismatch` (422), `duplicate` (409), `invalid_encrypted_input` (422), `validation_error` (422), `contract_paused` (409), `rate_limited` (429 + `Retry-After`), `rpc_degraded` (502), `internal_error` (500).

## Authentication

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/auth/nonce?address=0x…` | public (rate-limited 20/min/IP) | Returns `{ nonce, message, expiresAt }` — SIWE message bound to chain 97, host and origin. |
| POST | `/api/auth/verify` | public | Body `{ message, signature }`. Verifies SIWE (domain, chain 97, nonce unused/unexpired, EIP-191 signature) → sets `veilora_session` HttpOnly cookie (8h, SameSite=Lax, Secure in prod) → returns `{ wallet, organizations, activeOrgId, expiresAt }`. |
| GET | `/api/auth/session` | cookie | Returns `{ wallet, organizations, activeOrgId }` or `{ wallet: null, organizations: [], activeOrgId: null }`. |
| DELETE | `/api/auth/session` | cookie | Destroys session row + clears cookie. |

**API keys**: `Authorization: Bearer vlk_live_…` (read-only). Scopes: `payroll:read`, `treasury:read`, `evidence:read`, `webhooks:write`. Rate limit 60/min per key. Mutating routes reject API keys (`403`).

**Idempotency**: every mutating route wrapped with `withIdempotency` requires header `Idempotency-Key: <8–128 chars>`. Same key + same body → stored response replayed; same key + different body → `409 idempotency_conflict`.

## Organization & membership

| Method | Path | Permission | Body / Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/organizations` | session | Lists organizations for the session wallet. |
| POST | `/api/v1/organizations` | session (idempotent) | `{ txHash, orgId, name, kind }` — verifies `OrganizationRegistered` event + calldata, inserts org + owner member, selects org. |
| POST | `/api/v1/organizations/:id/select` | member | Sets active org in session. |
| GET | `/api/v1/organizations/:id/members` | member | Lists members. |
| POST | `/api/v1/organizations/:id/members` | `act:org.manage` | `{ wallet, role, displayName?, txHash? }` — roles with on-chain hash require verified `RoleGranted` tx. |
| GET/POST | `/api/v1/organizations/:id/contributors` | `view:payroll` / `act:payroll.create` | Contributor directory (`{ name, team?, wallet }`). |
| POST | `/api/v1/organizations/:id/pause` | `act:security.pause` | `{ txHash, paused }` — verifies `OrganizationPausedChanged`. |

## Payroll

| Method | Path | Permission | Body / Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/payroll/batches?orgId=` | `view:payroll` / `payroll:read` | Batches with entries. |
| POST | `/api/v1/payroll/batches` | `act:payroll.create` | `{ orgId, txHash, period, entries:[{name?,team?,recipient}] }` — verifies `BatchCreated`, cross-checks calldata (`orgId`, `period == keccak256(periodLabel)`, recipients order, encrypted input count), records entries + handles. Returns `BatchDetail`. |
| GET | `/api/v1/payroll/batches/:id?orgId=` | `view:payroll` / `payroll:read` | `{ batch: BatchDetail }` with entries, approval (+decisions), disclosures. |
| POST | `/api/v1/payroll/batches/:id/policy-verdict` | `act:payroll.encrypt` | `{ orgId, txHash }` — verifies `PolicyVerdictFinalized`, stores budget/cap booleans, state `POLICY_CHECKED`/`POLICY_FAILED`. |
| POST | `/api/v1/payroll/batches/:id/approval-request` | `act:payroll.create` | `{ orgId, txHash }` — verifies `BatchApprovalRequested`, creates pending approval row from `VeilApprovalManager.getRequest`. |
| POST | `/api/v1/payroll/batches/:id/approvals` | `act:approval.decide` | `{ orgId, txHash }` — same as generic decision endpoint (path compatibility). |
| POST | `/api/v1/payroll/batches/:id/execution` | `act:payroll.execute` | `{ orgId, txHash }` — verifies `BatchSettled`; marks `CONFIRMED` (indexer marks `SETTLED` after 3 confirmations). |
| POST | `/api/v1/payroll/batches/:id/disclosures` | `act:disclosure.grant` | `{ orgId, txHash, granteeWallet, expiresAt? }` — verifies `DisclosureGranted`, stores grant + evidence. |
| POST | `/api/v1/payroll/batches/:id/disclosure-attempts` | `view:payroll` | `{ orgId }` — checks on-chain `canUserDecryptTotal` is false, records `payroll.decryption_denied` evidence; 422 if wallet does have ACL. |

## Approvals

| Method | Path | Permission | Body / Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/approvals?orgId=` | session member / `payroll:read` | Approvals with decisions. |
| POST | `/api/v1/approvals/:requestId/decisions` | `act:approval.decide` | `{ orgId, txHash }` — verifies `DecisionRecorded(approver == wallet)`, ensures approval row from `getRequest`, updates status/count, records evidence + webhook event. |

## Treasury

| Method | Path | Permission | Body / Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/treasury/assets?orgId=` | member / `treasury:read` | On-chain treasury state: token/treasury/payroll/approval manager addresses, record/budget/headroom handles, hasBudget, policy id/version, lastHeadroomOk. |
| GET | `/api/v1/treasury/disclosures?orgId=` | `view:treasury` | List disclosure grants. |
| POST | `/api/v1/treasury/disclosures` | `act:disclosure.grant` | `{ orgId, txHash, grantee, scope? }` — verifies `DisclosureGranted` on treasury; stores grant + evidence + event. |
| DELETE | `/api/v1/treasury/disclosures/:id?orgId=` | `act:disclosure.grant` | Marks revoked in governance ledger (prospective only; ACL cannot be recalled). |

## Grants

| Method | Path | Permission | Body / Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/grants/programs?orgId=` | `view:grants` | Programs. |
| POST | `/api/v1/grants/programs` | `act:grants.review` | `{ orgId, txHash }` — verifies `ProgramCreated`. |
| GET | `/api/v1/grants/allocations?orgId=` | `view:grants` | Allocations. |
| POST | `/api/v1/grants/allocations` | `act:grants.review` | `{ orgId, txHash }` — verifies `GrantRequested`, creates allocation + approval row from `getRequest`. |
| POST | `/api/v1/grants/allocations/:id/verdict` | `act:grants.review` | `{ orgId, txHash }` — verifies `GrantVerdictFinalized`, updates state/ceiling. |
| POST | `/api/v1/grants/allocations/:id/execution` | `act:grants.disburse` | `{ orgId, txHash }` — verifies `GrantDisbursed`. |

## Evidence, indexer, developer, health

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/evidence/events` | member / `evidence:read` | Query `orgId, module?, classification?, q?, from?, to?, limit (1–100), cursor`. Returns `{ events, nextCursor }`. |
| POST | `/api/v1/indexer/sync` | session or `x-cron-secret` | Runs reorg-aware indexer (3 confirmations), dispatches webhooks; returns sync result. |
| GET/POST | `/api/v1/api-keys` | `act:developer.keys` | List/issue scoped key (`vlk_live_…`, returned once). |
| DELETE | `/api/v1/api-keys/:id` | `act:developer.keys` | Revoke key. |
| GET/POST | `/api/v1/webhooks` | `act:developer.keys` | List / register `{ orgId, url, events }` → `{ webhook, secret }` (secret shown once). |
| PATCH/DELETE | `/api/v1/webhooks/:id` | `act:developer.keys` | Toggle active / delete. |
| POST | `/api/v1/webhooks/:id/test` | `act:developer.keys` | Queues + dispatches `webhook.test` delivery. Returns `{ delivery }`. |
| GET | `/api/v1/health` | public | `{ ok, mode, deployment, db, rpc, lastIndexedBlock }`. |

## Webhook signature verification

```ts
import { createHmac, timingSafeEqual } from "node:crypto";
const expected = "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex");
const ok = timingSafeEqual(Buffer.from(expected), Buffer.from(header));
```

Dedupe consumers by delivery `id` (`wd_…`). Deliveries retry with exponential backoff up to 5 attempts then stay recorded as failed (dead-letter status).
