# VEILORA

**Confidential Financial Operations Infrastructure**
*Your financial operations. Your rules. Your privacy.*

VEILORA lets organizations — enterprises, DAOs, foundations, NGOs and autonomous agents — run payroll, treasury, grants, procurement and agent-driven financial workflows on public blockchains without exposing the sensitive economic information that makes their operations vulnerable.

Built for the **BNB Privacy Hackathon** (Zama Confidential Onchain Finance track) by **AI Azimara**.

---

## What is implemented in this repository

This repository contains the **full platform experience**: landing page, complete application shell and all six product systems with working workflows, an approval engine, disclosure grants, audit evidence, a developer platform and the original NOCTURNE design system.

| Area | Status in this build |
| --- | --- |
| NOCTURNE design system (tokens, typography, icon family, components) | Implemented |
| Landing page + living 3D emblem (custom canvas trefoil renderer) | Implemented |
| App shell: collapsible sidebar, org/network switchers, ⌘K palette, notifications, security center, profile/preferences | Implemented |
| Veil Treasury — assets vs encrypted records, budgets, operations, disclosure grants, versioned policies | Implemented (workflow level) |
| Veil Payroll — 24-contributor flagship: client-side encryption, encrypted policy checks (budget + per-cap), 2-of-2 approvals, settlement state machine, sealed evidence, guided demo, unauthorized-decryption denial demo, CSV import with validation/duplicate detection | Implemented (workflow level) |
| Veil Grants — sealed review, encrypted allocations, milestone-gated disbursement, privacy-aware impact report | Implemented (workflow level) |
| Veil Procurement — sealed offers, authorized evaluator access with denial path, award + policy disclosure | Implemented (workflow level) |
| Veil Agents — mandate envelopes, spend/tx limits, human approval gates, prospective revocation | Implemented (workflow level) |
| Approvals — thresholds, expiry, duplicate prevention, decision record | Implemented |
| Veil Intelligence / Privacy Observatory — coverage, disclosure activity, policy log, evidence, network health | Implemented |
| Activity & Evidence — filterable append-style audit trail, expandable evidence, JSON export | Implemented |
| Organization — members, 9-role permission matrix, invite/suspend, emergency pause, tenant-isolation doctrine | Implemented (workflow level) |
| Developer platform — v1 API reference, error model, rate limits, SDK design target, API keys, signed webhooks | Implemented (reference level) |
| Zama fhEVM integration, smart contracts, NestJS/PostgreSQL/Redis backend, BNB testnet deployment | **Planned — see honesty note** |

## Honesty note (read this first)

This build is a **sandbox experience**, and it says so inside itself (persistent banner + `SIM` badges on every simulated surface):

- **Cryptography:** confidential inputs are encrypted with **AES-256-GCM via the browser WebCrypto API** to demonstrate the confidential-input choreography. This is **not homomorphic encryption**. The production path is the **Zama fhEVM client SDK + TFHE encrypted contract state**. Policy checks render the exact FHE expressions they will use (`FHE.le(FHE.sum(entries), budget)`) and are tagged `SIM`.
- **Settlement:** the settlement pipeline (`SUBMITTED → CONFIRMED → SETTLED`) and all settlement references are simulated. References always carry the `SIM_0x` prefix and are deterministic — they are never presented as real transaction hashes.
- **Balances, wallets, identities:** seeded demo data, clearly labeled.
- **Revocation semantics:** disclosure revocation is enforced **prospectively only**; already-disclosed information cannot be recalled, and the UI states this explicitly.

No fabricated production functionality: the platform never claims an integration it does not have.

## Architecture

```
app/
  page.tsx, landing-client.tsx     — landing (hero, systems, engine, privacy matrix, pricing)
  icon.svg                         — original glyph favicon
  (app)/                           — authenticated-style platform shell (route group)
    layout.tsx                     — WorkspaceProvider + AppShell
    command/ treasury/ payroll/ grants/ procurement/
    agents/ intelligence/ activity/ approvals/ organization/ developer/
components/
  AppShell.tsx                     — sidebar, topbar, palette, dropdowns, SIM banner
  KnotCanvas.tsx                   — custom 2D-canvas 3D trefoil emblem (pulse-reactive,
                                     reduced-motion static frame, DPR cap, offscreen pause)
  Icons.tsx                        — original VeilGlyph + ~45-icon consistent family
  ui.tsx                           — NOCTURNE component kit
  charts.tsx                       — dependency-free SVG visualizations (sparkline, donut,
                                     bars, gauge, animated policy→execution flow)
lib/
  types.ts                         — domain model (roles, ops, state machines, evidence)
  data.ts                          — seeded December-2026 organization scenario
  store.tsx                        — application service layer: state machines, approvals,
                                     disclosure grants, audit trail, notifications, prefs,
                                     localStorage persistence, simulated wallet
  simcrypto.ts                     — honestly-labeled crypto layer (WebCrypto + SIM refs)
  format.ts                        — formatting helpers
```

**Explicit separation:** presentation (components) holds no financial execution logic; all workflow orchestration lives in the service layer (`lib/store.tsx`); all cryptographic behavior is isolated in `lib/simcrypto.ts` behind an interface a Zama adapter can replace.

## State machine (all financial operations)

`DRAFT → VALIDATING → ENCRYPTING → READY_FOR_APPROVAL → PENDING_APPROVAL → APPROVED → SUBMITTED → CONFIRMED → SETTLED` with `FAILED / EXPIRED / CANCELLED` terminal states. Operations are never marked settled on submission alone; every transition is appended to the state history with attribution.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start   # production build
npm run typecheck  # strict TypeScript
```

## Production roadmap (summary)

1. Zama fhEVM contract suite (`VeilOrganizationRegistry`, `VeilPolicyEngine`, `VeilConfidentialTreasury`, `VeilPayrollManager`, `VeilGrantManager`, `VeilProcurementManager`, `VeilApprovalManager`, `VeilAuditRegistry`) on BNB Smart Chain testnet.
2. `PrivacyAdapter` / `ChainAdapter` / `SettlementAdapter` seam implementations replacing the simulation boundary — no API changes required by design.
3. NestJS + PostgreSQL + Redis service layer behind the same interfaces (idempotency keys, reorg-aware indexing, DLQs, tenant isolation at DB and service layers).
4. Threat models per confidential workflow, adversarial test suites, Playwright end-to-end coverage, observability (OpenTelemetry), CI/CD and reproducible deployment.

*VEILORA and its branding are creative directions, not trademark-cleared assets. Pricing shown is illustrative for market validation.*
