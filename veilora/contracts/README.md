# VEILORA fhEVM Contract Scaffold

> **READ THIS FIRST — HONESTY CONTRACT**
> This directory is a **scaffold**: architecture-complete Solidity sources that compile against the
> Zama fhEVM toolchain. **They are NOT compiled, deployed or executed anywhere in this sandbox.**
> No address in this repository is a real deployment. The VEILORA web application *simulates* the
> runtime behaviour of these contracts (WebCrypto stand-in, `SIM_`-prefixed references) and labels
> every simulated surface. Do not quote this scaffold as a live integration.

## Target stack

| Layer | Technology |
| --- | --- |
| Confidential computing | Zama fhEVM — TFHE over EVM (fully homomorphic encryption on-chain) |
| Chain | BNB Smart Chain (production target); fhEVM coprocessor via configured relayer |
| Client encryption | `fhevm` browser SDK (`createFhevmInstance`) — client-side TFHE input encryption |
| Gateway | `GatewayCaller` pattern — asynchronous, KMS-signed decryption of permitted values |
| Toolchain | Hardhat + `@fhevm/hardhat-plugin` (`npx hardhat test`, `npx hardhat deploy`) |

> Version note: the fhEVM library renamed its core library across releases (`TFHE` ≤ 0.6 → `FHE`
> in 0.7/0.8) and moved gateway helpers (`getDecryptionResult` → `GatewayCaller.requestDecryption`).
> These sources are written against the **0.8-style `FHE` + `GatewayCaller`** API. When you pin a
> version, diff the imports against that release before compiling.

## Contracts

| File | Purpose | Encrypted state |
| --- | --- | --- |
| `contracts/MockConfidentialERC20.sol` | Minimal confidential ERC-20 stand-in for local/testnet runs | encrypted balances `mapping(address → euint64)` |
| `contracts/ConfidentialTreasuryVault.sol` | Per-asset confidential treasury: deposit, encrypted internal transfer, encrypted budget ceiling, gateway-disclosed audit | encrypted treasury record `euint64`, encrypted budget `euint64`, policy result `ebool` |
| `contracts/ConfidentialPayrollSettlement.sol` | Batch payroll: per-entry encrypted amounts, homomorphic aggregate, encrypted budget policy check, per-recipient payout | `euint64[]` entries, `euint64` sum, `ebool` policy verdict |
| `contracts/SealedBidProcurement.sol` | Sealed-bid RFPs: bids encrypted at commit time, homomorphic ranking, award without revealing losing bids, time-boxed disclosure | `mapping(rfqId → euint64[])` bids, `euint64` best |
| `contracts/VeilPolicyGuard.sol` | On-chain agent mandates: encrypted spend limits & usage accumulation, encrypted pre-authorisation check, kill switch | `euint64` limit/spent per agent, `ebool` allowance |

## What is genuinely confidential here

- Individual amounts (salaries, bids, treasury records) exist **only as `euint64` ciphertexts**.
- Policy checks (`FHE.le`, `FHE.select`, add-chain aggregation) operate **on ciphertexts** — the
  contract never holds a plaintext amount.
- Decryption of any value requires the ACL (`FHE.allowThis` / `FHE.allow`) **and** the gateway's
  KMS-signed asynchronous flow — there is no owner backdoor in the design.
- Publicly emitted events carry **commitments and references only** (no amounts).

## What is deliberately NOT handled in the scaffold

- Production ACL of the real coprocessor relayer & KMS key ceremony — placeholder config in
  `hardhat.config.ts`, wired through environment variables only.
- Gas tuning for `FHE.mul`-heavy paths (flagged inline where used; the design avoids it).
- Upgradeability/proxy strategy — intentionally plain contracts for auditability.
- Fee/penalty logic for late RFP disclosure — noted in `SealedBidProcurement` as a TODO.

## Layout

```
contracts/
├── contracts/                     # Solidity sources (0.8-style FHE API)
├── scripts/deploy.ts              # Deploy every contract to the configured network
├── test/ConfidentialTreasuryVault.test.ts
│                                  # fhEVM instance-based tests (mock signer + input proofs)
├── hardhat.config.ts              # @fhevm/hardhat-plugin, zama / bnbTestnet networks
├── package.json                   # contracts-only workspace (do NOT merge into the app)
└── .env.example                   # RPC + private key + coprocessor/gateway placeholders
```

## Bring-up sequence (on a real machine, not this sandbox)

```bash
cd contracts
cp .env.example .env          # fill RPC + key + coprocessor addresses
npm install
npx hardhat compile
npx hardhat test              # runs the fhEVM instance test harness
npx hardhat run scripts/deploy.ts --network zama   # or your BSC testnet endpoint
```

After deployment, the addresses feed the app's `lib/fhevm.ts` registry (the sandbox registry
holds `SIM_*` placeholders). Until then, the UI keeps the simulation contract: **AES-256-GCM
stand-in, `SIM_` settlement references, SIMULATION badges everywhere.**
