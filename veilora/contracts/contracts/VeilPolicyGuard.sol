// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

/* ============================================================================
   VeilPolicyGuard — on-chain agent mandates with encrypted limits (SCAFFOLD)
   ---------------------------------------------------------------------------
   Registers AI agents with an ENCRYPTED spend limit and accumulates encrypted
   usage. Pre-authorisation is a homomorphic check: FHE.le(proposed, remaining)
   where remaining = limit − spent is computed on ciphertexts. The verdict is
   an ebool the agent owner can locally decrypt — the limit itself never
   leaves the encrypted domain. A kill switch revokes instantly.

   SCAFFOLD NOTICE: un-audited, NOT deployed by this repository. The VEILORA
   Agent Control Room simulates mandate enforcement (limits, policy checks,
   kill switch) with SIMULATION badges until deployment.
   ============================================================================ */

import { FHE, euint64, ebool } from "fhevm/lib/FHE.sol";

contract VeilPolicyGuard {
    enum AgentStatus { Active, Paused, Revoked }

    struct Mandate {
        AgentStatus status;
        address owner;
        bytes32 opsBitmap;         // plaintext capability whitelist (config, not financial data)
        uint64 expiresAt;
        euint64 spendLimit;        // encrypted lifetime cap
        euint64 txLimit;           // encrypted per-transaction cap
        euint64 spent;             // encrypted accumulated usage
    }

    address public governor;
    mapping(uint256 => Mandate) private _mandates;
    uint256 public mandateCount;

    event MandateRegistered(uint256 indexed id, address indexed owner, bytes32 opsBitmap, bytes32 limitHandle);
    event MandateStatus(uint256 indexed id, AgentStatus status);
    event UsageReported(uint256 indexed id, bytes32 spentHandle);
    event Preauthorisation(uint256 indexed id, bytes32 verdictHandle); // ebool, never a bool

    modifier onlyGovernor() { require(msg.sender == governor, "auth"); _; }

    constructor() { governor = msg.sender; }

    /* ---------------------------- registration ---------------------------- */

    /// @notice limits arrive user-encrypted (agent operator encrypts
    /// client-side via the fhevm SDK).
    function registerMandate(
        address owner,
        bytes32 opsBitmap,
        uint64 expiresAt,
        bytes32 handleSpendLimit, bytes calldata proofLimit,
        bytes32 handleTxLimit, bytes calldata proofTx
    ) external onlyGovernor returns (uint256 id) {
        require(expiresAt > block.timestamp, "expiry");
        id = mandateCount;
        Mandate storage m = _mandates[id];
        m.status = AgentStatus.Active;
        m.owner = owner;
        m.opsBitmap = opsBitmap;
        m.expiresAt = expiresAt;
        m.spendLimit = FHE.fromExternal(handleSpendLimit, proofLimit);
        m.txLimit = FHE.fromExternal(handleTxLimit, proofTx);
        m.spent = FHE.asEuint64(0);
        FHE.allowThis(m.spendLimit); FHE.allowThis(m.txLimit); FHE.allowThis(m.spent);
        FHE.allow(m.spendLimit, owner); // owner sees their own cap, nobody else's
        FHE.allow(m.txLimit, owner);
        mandateCount += 1;
        emit MandateRegistered(id, owner, opsBitmap, euint64.unwrap(m.spendLimit));
    }

    /* ------------------------- authorisation core ------------------------- */

    /// @notice Homomorphic pre-authorisation. Verdict = proposed ≤ remaining.
    /// The VERDICT handle is permitted to the caller for local decryption;
    /// limits, tx caps and accumulated usage stay sealed.
    function preauthorise(uint256 id, bytes32 handleProposed, bytes calldata proofProposed)
        external returns (ebool verdict)
    {
        Mandate storage m = _mandates[id];
        require(m.status == AgentStatus.Active, "mandate: inactive");
        require(block.timestamp <= m.expiresAt, "mandate: expired");
        require(m.owner == msg.sender, "auth: owner");

        euint64 proposed = FHE.fromExternal(handleProposed, proofProposed);

        /* remaining = limit − spent  (homomorphic, no decryption) */
        euint64 remaining = FHE.sub(m.spendLimit, m.spent);
        ebool withinSpend = FHE.le(proposed, remaining);
        ebool withinTx = FHE.le(proposed, m.txLimit);

        /* branchless conjunction: verdict = withinSpend AND withinTx
           expressed via select to stay in the encrypted domain. */
        verdict = FHE.select(withinSpend, withinTx, FHE.asEbool(false));
        FHE.allowThis(verdict);
        FHE.allow(verdict, msg.sender);
        emit Preauthorisation(id, ebool.unwrap(verdict));
    }

    /// @notice Post-execution usage accumulation (called after settlement).
    function reportUsage(uint256 id, bytes32 handleUsed, bytes calldata proof) external onlyGovernor {
        Mandate storage m = _mandates[id];
        require(m.status == AgentStatus.Active, "mandate: inactive");
        euint64 used = FHE.fromExternal(handleUsed, proof);
        m.spent = FHE.add(m.spent, used);
        FHE.allowThis(m.spent);
        emit UsageReported(id, euint64.unwrap(m.spent));
    }

    /* ---------------------------- kill switch ----------------------------- */

    function pause(uint256 id) external {
        require(_mandates[id].owner == msg.sender || msg.sender == governor, "auth");
        _mandates[id].status = AgentStatus.Paused;
        emit MandateStatus(id, AgentStatus.Paused);
    }

    /// @notice Irrevocable kill switch — matches the app's "Revoke" doctrine.
    function revoke(uint256 id) external onlyGovernor {
        _mandates[id].status = AgentStatus.Revoked;
        emit MandateStatus(id, AgentStatus.Revoked);
    }

    /* --------------------------- evidence reads --------------------------- */

    function spentHandle(uint256 id) external view returns (bytes32) {
        return euint64.unwrap(_mandates[id].spent);
    }
    function limitHandle(uint256 id) external view returns (bytes32) {
        return euint64.unwrap(_mandates[id].spendLimit);
    }
    function opsBitmapOf(uint256 id) external view returns (bytes32) {
        return _mandates[id].opsBitmap;
    }
}
