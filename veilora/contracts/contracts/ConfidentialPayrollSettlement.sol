// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

/* ============================================================================
   ConfidentialPayrollSettlement — encrypted batch payroll (SCAFFOLD)
   ---------------------------------------------------------------------------
   Batch entries arrive as user-encrypted euint64 values. The batch aggregate
   is computed homomorphically (add chain — FHE.sum is expressed as repeated
   FHE.add since the library exposes binary ops), the encrypted budget policy
   verdict is produced with FHE.le, and payouts move sealed amounts.

   SCAFFOLD NOTICE: un-audited, NOT deployed by this repository. The VEILORA
   app's Payroll Studio simulates this exact sequence (validate → encrypt →
   policy → approve → settle) with SIMULATION badges until deployment.
   ============================================================================ */

import { FHE, euint64, ebool } from "fhevm/lib/FHE.sol";

interface IConfidentialTokenTransfer {
    function confidentialTransferFrom(address from, address to, euint64 amount) external;
}

contract ConfidentialPayrollSettlement {
    enum BatchState { Committed, PolicyChecked, Approved, Settled, Cancelled }

    struct Batch {
        BatchState state;
        uint32 entryCount;
        euint64 total;                 // homomorphic aggregate, never decrypted on-chain
        mapping(uint256 => euint64) entries;
        mapping(uint256 => address) recipients;
        ebool policyVerdict;           // FHE.le(total, budget), stays encrypted
        address treasurySource;
    }

    address public governor;
    IConfidentialTokenTransfer public immutable token;
    mapping(uint256 => Batch) private _batches;
    uint256 public batchCount;

    event BatchCommitted(uint256 indexed batchId, uint32 entryCount, bytes32 totalHandle);
    event PolicyEvaluated(uint256 indexed batchId, bytes32 verdictHandle);
    event BatchApproved(uint256 indexed batchId, address indexed approver);
    event BatchSettled(uint256 indexed batchId, bytes32 totalHandle);

    modifier onlyGovernor() { require(msg.sender == governor, "auth"); _; }

    constructor(address token_) {
        token = IConfidentialTokenTransfer(token_);
        governor = msg.sender;
    }

    /// @notice Commit a batch: entries come pre-encrypted client-side.
    /// amounts: ciphertext handles; proofs: coprocessor input proofs.
    function commitBatch(
        address treasurySource,
        uint64[] calldata recipientsIdx,   // indices into recipients array below
        address[] calldata recipients,
        bytes32[] calldata amounts,
        bytes[] calldata proofs
    ) external onlyGovernor returns (uint256 batchId) {
        require(amounts.length == proofs.length, "len mismatch");
        require(amounts.length > 0 && amounts.length <= 256, "batch size 1..256");

        batchId = batchCount;
        Batch storage b = _batches[batchId];
        b.state = BatchState.Committed;
        b.entryCount = uint32(amounts.length);
        b.treasurySource = treasurySource;

        /* Homomorphic aggregate: add-chain over encrypted entries. */
        euint64 total = FHE.asEuint64(0);
        for (uint256 i = 0; i < amounts.length; i++) {
            euint64 entry = FHE.fromExternal(amounts[i], proofs[i]);
            b.entries[i] = entry;
            FHE.allowThis(entry);
            b.recipients[i] = recipients[recipientsIdx[i]];
            total = FHE.add(total, entry);
        }
        b.total = total;
        FHE.allowThis(total);
        FHE.allow(total, governor); // governor may locally decrypt the AGGREGATE only

        batchCount += 1;
        emit BatchCommitted(batchId, uint32(amounts.length), euint64.unwrap(total));
    }

    /// @notice Encrypted policy check against an encrypted budget envelope:
    /// verdict = FHE.le(total, budget). Verdict remains encrypted; approvers
    /// get local-decrypt permits for the VERDICT — never for entry amounts.
    function evaluateBudgetPolicy(uint256 batchId, bytes32 handleBudget, bytes calldata inputProof) external onlyGovernor {
        Batch storage b = _batches[batchId];
        require(b.state == BatchState.Committed, "state");
        euint64 budget = FHE.fromExternal(handleBudget, inputProof);
        FHE.allowThis(budget);

        b.policyVerdict = FHE.le(b.total, budget);
        FHE.allowThis(b.policyVerdict);
        FHE.allow(b.policyVerdict, governor);
        b.state = BatchState.PolicyChecked;
        emit PolicyEvaluated(batchId, euint64.unwrap(b.policyVerdict));
    }

    /// @notice Human authorization (the app's 2-of-2 approval engine resolves
    /// off-chain and calls this once quorum is reached).
    function markApproved(uint256 batchId) external onlyGovernor {
        Batch storage b = _batches[batchId];
        require(b.state == BatchState.PolicyChecked, "state");
        b.state = BatchState.Approved;
        emit BatchApproved(batchId, msg.sender);
    }

    /// @notice Settle: sealed transfers to every recipient. An entry larger
    /// than the aggregate (impossible by construction) or a failed clamped
    /// transfer moves zero — payouts cannot corrupt the batch aggregate.
    function settleBatch(uint256 batchId) external onlyGovernor {
        Batch storage b = _batches[batchId];
        require(b.state == BatchState.Approved, "state");
        for (uint256 i = 0; i < b.entryCount; i++) {
            token.confidentialTransferFrom(b.treasurySource, b.recipients[i], b.entries[i]);
        }
        b.state = BatchState.Settled;
        emit BatchSettled(batchId, euint64.unwrap(b.total));
    }

    /* --------------------------- evidence reads --------------------------- */

    function batchTotalHandle(uint256 batchId) external view returns (bytes32) {
        return euint64.unwrap(_batches[batchId].total);
    }
    function entryHandle(uint256 batchId, uint256 idx) external view returns (bytes32) {
        return euint64.unwrap(_batches[batchId].entries[idx]);
    }
    function verdictHandle(uint256 batchId) external view returns (bytes32) {
        return ebool.unwrap(_batches[batchId].policyVerdict);
    }
}
