# VEILORA Privacy, Disclosure & Threat Model

## 1. Confidentiality matrix

| Data element | Sandbox mode | Live mode (deployed contracts) | Public metadata | Residual leakage |
| --- | --- | --- | --- | --- |
| Payroll compensation amounts | AES-256-GCM simulation (`enc_*` refs) | Zama `euint64` ciphertexts; only handles stored/emitted | Entry count, recipient addresses, period hash | Recipient balances and transfer graph if recipients spend immediately; timing |
| Batch aggregate total | Sealed reference; local band hidden after encryption | `FHE.sum` of entries; decryptable only via `grantDisclosure` ACL grant | Total handle emitted in `BatchCreated` | Handle is public; value requires permit + ACL grant |
| Payroll budget & per-contributor cap | SES policy simulation | Encrypted `euint64` set by `setPolicy` | Policy id/version, handles | None from ciphertext; verdict booleans are public |
| Budget / cap policy verdicts | Simulated `PolicyCheckResult` | `ebool` made publicly decryptable; finalized with KMS proofs | `budgetPassed`, `capPassed` booleans | Leaks whether policy passed (intended public signal) |
| Treasury record & budget | SES balance reference | `euint64` record/budget; owner ACL default; grantees via `grantDisclosure` | Has-budget flag, policy id/version, handle | Participation in treasury funding is visible (no value) |
| Headroom verdict | n/a | `evaluateHeadroom` → KMS-signed public decrypt → `verifyHeadroom` | Verdict boolean | One bit (record ≤ budget) is public |
| Grant program ceiling & allocations | Encrypted refs in local state | `euint64` ceiling and allocation; ceiling verdict publicly decryptable | Program id, recipient, policy version | Grant existence/recipient + within-ceiling boolean |
| Procurement sealed bids | `enc_bid_*` simulation | `euint64` bid amounts; lowest-bid selection homomorphic | Bidder address, bid count, rfq window | Winner index & address; winning amount only if disclosure window used |
| Approvals and decisions | In-browser state + audit trail | On-chain `RequestCreated`/`DecisionRecorded` events, approver addresses | Fully public | Who approved what operation (intended accountability) |
| Agent mandates / executions | Sandbox state | `VeilPolicyGuard` mandate + preauth/consume events | Agent id, allowed actions, spent handle | Operation occurrence, mandate limits; amounts encrypted |
| Evidence ledger | Browser state + export | `VeilAuditRegistry` on-chain evidence + SQLite projection | Public by design (ids, tx hashes, classifications, details redacted per classification) | Linked to public tx graph |

## 2. What is explicitly NOT hidden (honesty boundary)

- Wallet addresses of owner, payroll admins, approvers, contributors/recipients, agent operators.
- Transaction timing, gas usage, contract addresses, function selectors, entry counts, event occurrence and handles.
- Settlement transfers: the payroll contract settles each recipient separately via `VeilConfidentialToken.confidentialTransferFrom`; the token contract's balances stay encrypted, but an observer can infer *that* a transfer occurred to a given recipient at a given time.
- Information already decrypted cannot be un-known: ACL grants (`FHE.allow`) are persistent on-chain; the governance `DisclosureGranted` expiry/revocation ledger is prospective metadata only. Never claim retroactive cryptographic revocation.
- Public verdicts (policy pass/fail, headroom ≤ budget, grant within ceiling) intentionally reveal one bit.

## 3. Access & disclosure governance

- **On-chain roles**: `Organization owner` (registry owner), `VEIL_CONTROLLER`, `VEIL_PAYROLL_ADMIN`, `VEIL_APPROVER`, `VEIL_AUDITOR`, `VEIL_SECURITY_ADMIN`. Contracts check roles directly via `registry.hasRole`.
- **Server RBAC** (`lib/rbac.ts`): 9 roles, 30 permission keys, route allow-lists. Separate from on-chain roles; server RBAC only gates API access, never substitutes for cryptographic ACLs.
- **Decryption paths**:
  1. Public decryption (`decryptPublicValues`) only for values explicitly `FHE.makePubliclyDecryptable`: payroll budget/cap verdicts, treasury headroom, grant ceiling verdict, procurement best index. Finalized on-chain with `FHE.checkSignatures` KMS proofs.
  2. User decryption (`decryptValues`) via `FHE.allow` ACL: payroll aggregate to grantees per `grantDisclosure`; treasury record/budget to grantee; confidential token balances to the account owner.
  3. Denial: `canUserDecryptTotal` checked before decrypt in UI; `/disclosure-attempts` verifies on-chain ACL is absent and records the denied attempt.
- **Approvals**: 2-of-2 required on payroll requests, treasury withdrawals above policy, grant disbursements, and human-gated agent operations. `VeilApprovalManager` prevents duplicate decisions per approver and duplicate requests via `activeRequest[(org,module,opId)]`. Approvals expire (72h) and `isApproved` checks expiry.

## 4. Threat model

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Malicious client submits fake state / forged "tx hash" | Server verifies receipt status, event topic, decoded event args, tx sender and (for payroll create) calldata period/recipients via `verifyTx` + `decodeFunctionData` | Compromised RPC could lie; use dedicated/authenticated RPC in production |
| Unauthorized decryption | On-chain ACL (`FHE.allow`) + `canUserDecryptTotal`; KMS-signed proofs; server denies recording if ACL exists | Grant mistakes; grants are persistent |
| Replay / duplicate financial execution | On-chain state machine + `activeRequest` uniqueness; `Idempotency-Key` on mutating API routes; one-time preauth consume in PolicyGuard | Same key + different body returns 409 |
| Cross-tenant access | `orgId` scoping on every SQL query; membership check in `resolveAuth`/`requireOrgSession`; API keys fixed to key.org_id | Database operator has plaintext metadata |
| Compromised org admin / insider | On-chain owner vs role separation; 2-of-2 approvals; pause; audit registry; transparent metadata | Insiders with controller+approver keys can collude — multisig/HSM recommended |
| Metadata analysis | Documented leakage; no false claims of anonymity; consider mixing/stealth addresses as future work | Timing/flow correlation remains |
| Compromised agent | Mandate limits, expiry, action allow-list, one-time preauth, human gate for sensitive ops, revocation terminal | Off-chain agent runtime compromise before tx signing is out of scope |
| RPC outage / reorg | Bounded retries, indexer 3-confirmation depth, cursor + reorg reconcile, verified events | Long reorg beyond depth requires manual replay |
| Frontend tampering | All authorization enforced on-chain and server-side; frontend gating is UX only | XSS in app could trick user into signing |
| Webhook spoofing / duplication | HMAC-SHA256 signature, idempotent consumers by delivery id, https-only URLs, bounded retries | Receiver must verify signature and dedupe |
| Malformed encrypted inputs | SDK proof generation; contract `FHE.fromExternal` binds proof to contract + user; type checks (`externalEuint64`) | SDK/relayer bugs |
| Pause / emergency | `registry.setPaused` → contracts revert `OrgInactive`; API pause route verified on-chain; sandbox emergency pause blocks all actions | Pause cannot recall already-settled txs |
| Key / secret leakage | No keys in DB; API keys SHA-256 hashed; session tokens HttpOnly + hashed; `.env` gitignored | Browser wallet compromise out of scope |
| Supply-chain attack | Pinned SDK/viem/wagmi versions; lockfile; CI runs tests/build | npm registry compromise remains general risk |

## 5. Failure engineering

- Strict state machine: `DRAFT → VALIDATING → ENCRYPTING → READY_FOR_APPROVAL → PENDING_APPROVAL → APPROVED → SUBMITTED → CONFIRMED → SETTLED` plus `FAILED/EXPIRED/CANCELLED`; same-state rejected; server only marks `CONFIRMED` after receipt and `SETTLED` after 3 confirmations in the indexer.
- Sandbox never silently downgrades on encryption/policy failure: batch goes `FAILED`, audit logs violation.
- Mid-flight emergency pause cancels/fails in-flight sandbox operations.
- Approval expiry is enforced both by sweep (30s interval + focus) and on decision attempt.
- Removed/suspended approver decisions are re-evaluated out of pending approvals.
- Last active owner cannot be demoted or suspended in sandbox organization admin.
- Live client surfaces revert reasons, chain mismatch, manifest undeployed, and Zama SDK errors; no client-side state is marked confirmed without server receipt verification.
