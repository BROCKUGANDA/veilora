# VEILORA fhEVM Contracts

Solidity suite for **VEILORA — Confidential Financial Operations Infrastructure**, built on the current **Zama Protocol FHEVM v0.14** stack and targeting **BNB Smart Chain testnet (chainId 97)** (BSC testnet support went live on the Zama Protocol on 2026-12-15; the same contracts inherit `ZamaMultiChainConfig` so they can deploy to other supported Zama chains).

> **Status:** all 10 contracts compile with solc 0.8.27 and pass the Hardhat 3 local FHEVM test suite (`npx hardhat test`, 30 tests) including a 24-entry payroll batch HCU measurement. All 10 contracts are deployed on BNB Smart Chain testnet (chainId 97) at block `148862636`; `deployments/bscTestnet.json` records `status: "deployed"` with verified addresses and `deployments/bscTestnet.evidence.json` records the seeded 24-entry encrypted payroll (verdicts + 3 settlement chunks) and grant disbursement transactions.

## Stack

| Layer | Technology |
| --- | --- |
| Confidential computation | Zama Protocol FHEVM v0.14 (TFHE over EVM) |
| Chain | BNB Smart Chain testnet (chainId 97) — mainnet target Q1 2027 |
| Solidity library | `@fhevm/solidity@^0.14.9` |
| Toolchain | Hardhat 3 (ESM) + `@nomicfoundation/hardhat-toolbox-viem` + `@nomicfoundation/hardhat-ignition` + `@fhevm/hardhat-plugin-v3@^0.14.2` |
| Client SDK | `@zama-fhe/sdk@^3.9.2` (`bscTestnet` preset, hosted testnet relayer `https://relayer.testnet.zama.org`, no API key) |
| Tests | Node `node:test` with `network.create()` + `fhevm.helpers` / `cleartextDb` / `computeTransactionHCU` |

Do **not** use the legacy `fhevm@0.6` / `fhevm-contracts` / `GatewayCaller` API (removed in FHEVM v0.9+), and do not use the deprecated `@zama-fhe/relayer-sdk`.

## Contracts

| Contract | Purpose | Encrypted state | Key functions |
| --- | --- | --- | --- |
| `VeilOrganizationRegistry.sol` | Organizations, ownership, roles, emergency pause | — | `registerOrganization`, `grantRole`, `revokeRole`, `setPaused`, `hasRole`, `isActive` |
| `VeilPolicyEngine.sol` | Immutable versioned policy registry | — | `registerPolicyVersion`, `setPolicyActive`, `requireActive` |
| `VeilApprovalManager.sol` | 2-of-N approvals, expiry, duplicate prevention, rejection finality | — | `createRequest`, `decide`, `expire`, `isApproved` |
| `VeilAuditRegistry.sol` | Append-only evidence metadata (hashes/handles only) | — | `setWriter`, `recordEvidence`, `getEvidence` |
| `VeilConfidentialToken.sol` | Test/demo confidential settlement asset (`vcUSD`, 2 decimals). Not ERC-20/ERC-7984 | `euint64` balances | `mint`, `confidentialTransfer`, `confidentialTransferFrom`, `confidentialBalanceOf` |
| `VeilConfidentialTreasury.sol` | Encrypted treasury record + budget, policy-bound withdrawals, disclosures | `euint64` record / budget, `ebool` headroom | `setBudget`, `fund`, `release`, `proposeWithdrawal`, `executeWithdrawal`, `evaluateHeadroom`, `verifyHeadroom`, `grantDisclosure` |
| `VeilPayrollManager.sol` | Flagship confidential payroll: encrypted entries → `FHE.sum` + budget/cap verdicts → verified public decrypt → 2-of-2 → settlement → evidence | `euint64[]` amounts, `euint64` total, `ebool` verdicts | `setPolicy`, `createBatch`, `finalizePolicyVerdict`, `requestBatchApproval`, `settleBatch`, `grantDisclosure`, `canUserDecryptTotal` |
| `VeilGrantManager.sol` | Confidential grant programs and allocations with ceiling verdict + approvals | `euint64` ceiling/allocation, `ebool` verdict | `createProgram`, `requestGrant`, `finalizeCeilingVerdict`, `disburseGrant` |
| `VeilProcurementManager.sol` | Sealed-bid RFPs with homomorphic arg-min; winner index disclosed, winning amount only on request | `euint64[]` bids, encrypted best/index | `createRfq`, `commitBid`, `evaluateLowestBid`, `finalizeWinner`, `requestAmountDisclosure`, `discloseWinningAmount` |
| `VeilPolicyGuard.sol` | Agent mandates with encrypted spend/tx limits and replay-protected pre-authorization | `euint64` limits/spent, `ebool` verdict | `registerMandate`, `preauthorize`, `finalizePreauthorization`, `consumePreauthorization`, `setMandateStatus` |

### Cryptographic design notes

- FHE contracts inherit `ZamaMultiChainConfig` and import `FHE`, `euint64`, `ebool`, `externalEuint64` from `@fhevm/solidity/lib/FHE.sol`. Inputs arrive as typed `externalEuint64` values bound to chain + contract + sender and are converted with `FHE.fromExternal(handle, inputProof)`.
- Every stored ciphertext handle is `FHE.allowThis`'d. Handles intended for user decryption are also `FHE.allow(handle, reader)` (e.g., token balances for their holder, payroll total for an explicitly granted disclosure grantee).
- Contract-to-contract encrypted values use `FHE.allowTransient(handle, callee)` + direct `euint64` calls (payroll → treasury `release` → token `confidentialTransferFrom`).
- Policy verdicts are booleans, not amounts: `FHE.makePubliclyDecryptable(verdictHandle)` lets any client fetch `{ abiEncodedClearValues, decryptionProof }` via the Zama SDK's `decryptPublicValues`, and the contract verifies it on-chain with `FHE.checkSignatures([handle], abiEncodedClearTexts, proof)` before acting. A tampered value or proof reverts.
- Settlement transfers clamp to the encrypted balance (`FHE.select(FHE.le(amount, balance), amount, zero)`) and never underflow; transfers/events never contain plaintext amounts.
- `VeilConfidentialToken` is a test asset only, **not** ERC-20 or ERC-7984 (OpenZeppelin `confidential-contracts@0.5.3` pins `@fhevm/solidity@0.11.1`, incompatible with 0.14.9).
- ACL grants are persistent on-chain; disclosure `expiresAt` metadata is governance/UI-enforced. Never claim retroactive revocation of already-disclosed values.

## Commands

```bash
cd veilora/contracts
npm install
npm run build              # hardhat build + export ABIs → ../lib/chain/abis.json
npm test                   # hardhat test (local FHEVM cleartext stack)
npx hardhat test test/payroll.test.ts
```

### Deploy to BNB Smart Chain testnet

```bash
cp .env.example .env       # fill BSC_TESTNET_RPC_URL, BSC_TESTNET_PRIVATE_KEY, BSC_TESTNET_APPROVER_PRIVATE_KEY
npx hardhat ignition deploy --profile production --network bscTestnet ignition/modules/Veilora.ts
npm run write-deployment:bsc   # verifies bytecode on RPC → deployments/bscTestnet.json (status: deployed)
npm run seed:bsc               # executes real encrypted payroll + grant flows → deployments/bscTestnet.evidence.json
```

Deployment wiring (in `ignition/modules/Veilora.ts`): token module = treasury; treasury spenders = payroll + grant; approval manager modules = payroll + grant + treasury; audit registry writers = payroll + grant + treasury + procurement + policy guard.

### Currently implemented guardrails

- Unauthorized callers, wrong roles, non-members, paused orgs/contracts, zero-address and malformed inputs revert.
- Duplicate active approval requests rejected; one decision per approver; rejection final; expiry invalidates `isApproved`; duplicate settlement/disbursement/consume reverts.
- Encrypted policy verdicts require a KMS-signed proof verified on-chain (`FHE.checkSignatures`) — tampered clear values/proofs revert.
- Confidential token clamps overspend transfers and rejects non-module callers; 24-entry payroll batch measured with `fhevm.computeTransactionHCU` under the default 20M HCU / 5M depth limits.
- Deliberately out of scope for the demo: upgradeability/proxies (plain contracts), fee/penalty logic for late RFP disclosure, KMS key ceremony, and a production audited confidential token.

## Layout

```
contracts/                       Solidity sources (10 contracts)
test/                            Hardhat 3 node:test suite + helpers
ignition/modules/Veilora.ts      full-suite deploy + module wiring
scripts/export-abis.ts           exports ABIs for viem (app + scripts)
scripts/write-deployment.ts      verifies deployment on RPC, writes manifest
scripts/seed-demo.ts             BSC testnet real-FHE demo flow + evidence manifest
deployments/bscTestnet.json      deployment manifest (status: undeployed | deployed)
deployments/abis.json            compiled ABI export
```
