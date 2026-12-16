// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, ebool, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaMultiChainConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { VeilOrganizationRegistry } from "./VeilOrganizationRegistry.sol";
import { VeilPolicyEngine } from "./VeilPolicyEngine.sol";
import { VeilApprovalManager } from "./VeilApprovalManager.sol";
import { VeilAuditRegistry } from "./VeilAuditRegistry.sol";
import { VeilConfidentialTreasury } from "./VeilConfidentialTreasury.sol";

/// @title VeilPayrollManager
/// @notice Flagship confidential payroll workflow: encrypted entries -> homomorphic aggregate + budget/cap policy verdicts
///         -> verified public decryption -> 2-of-2 approval -> confidential settlement -> sealed evidence.
contract VeilPayrollManager is ZamaMultiChainConfig {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");
    bytes32 public constant ROLE_PAYROLL_ADMIN = keccak256("VEIL_PAYROLL_ADMIN");
    bytes32 public constant MODULE_PAYROLL = keccak256("payroll");
    bytes32 public constant EVIDENCE_POLICY = keccak256("policy_verdict");
    bytes32 public constant EVIDENCE_SETTLED = keccak256("settled");
    bytes32 public constant EVIDENCE_DISCLOSURE = keccak256("disclosure");

    uint32 public constant MAX_ENTRIES = 24;
    /// @notice Entries released per settlement transaction, keeping sequential HCU depth under Zama's 5M per-tx cap.
    uint32 public constant SETTLE_CHUNK_SIZE = 8;

    enum BatchState {
        None,
        Created,
        PolicyChecked,
        PolicyFailed,
        PendingApproval,
        Settled
    }

    struct PolicyCfg {
        bytes32 policyId;
        bytes32 policyVersion;
        euint64 budget;
        euint64 cap;
        bool set;
    }

    struct Batch {
        bytes32 orgId;
        bytes32 period;
        bytes32 policyId;
        bytes32 policyVersion;
        BatchState state;
        address creator;
        uint32 entryCount;
        uint32 settledCount;
        euint64 total;
        ebool budgetOk;
        ebool capOk;
        bool budgetPassed;
        bool capPassed;
        bool verdictFinalized;
        uint256 approvalRequestId;
        bool totalDisclosed;
        mapping(uint256 => address) recipients;
        mapping(uint256 => euint64) amounts;
    }

    VeilOrganizationRegistry public immutable registry;
    VeilPolicyEngine public immutable policyEngine;
    VeilApprovalManager public immutable approvalManager;
    VeilAuditRegistry public immutable auditRegistry;
    VeilConfidentialTreasury public immutable treasury;

    mapping(bytes32 => PolicyCfg) private _policy;
    mapping(uint256 => Batch) private _batches;
    uint256 public batchCount;

    event PolicySet(
        bytes32 indexed orgId,
        bytes32 indexed policyId,
        bytes32 indexed policyVersion,
        bytes32 budgetHandle,
        bytes32 capHandle
    );
    event BatchCreated(
        uint256 indexed batchId,
        bytes32 indexed orgId,
        address indexed creator,
        bytes32 period,
        bytes32 policyId,
        bytes32 policyVersion,
        uint32 entryCount,
        bytes32 totalHandle
    );
    event PolicyVerdictFinalized(
        uint256 indexed batchId, bool budgetPassed, bool capPassed, bytes32 indexed policyVersion
    );
    event BatchApprovalRequested(uint256 indexed batchId, uint256 indexed requestId);
    event BatchSettlementProgress(uint256 indexed batchId, uint32 settledCount, uint32 entryCount);
    event BatchSettled(uint256 indexed batchId, bytes32 totalHandle, uint32 entryCount);
    event DisclosureGranted(uint256 indexed batchId, address indexed grantee, bytes32 totalHandle);

    error NotAuthorized();
    error InvalidInput();
    error InvalidState();
    error OrgInactive();
    error PolicyNotSet();
    error AclSenderNotAllowed();

    constructor(
        address registry_,
        address policyEngine_,
        address approvalManager_,
        address auditRegistry_,
        address treasury_
    ) {
        registry = VeilOrganizationRegistry(registry_);
        policyEngine = VeilPolicyEngine(policyEngine_);
        approvalManager = VeilApprovalManager(approvalManager_);
        auditRegistry = VeilAuditRegistry(auditRegistry_);
        treasury = VeilConfidentialTreasury(treasury_);
    }

    function _requireController(bytes32 orgId) internal view {
        if (!registry.hasRole(orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        if (!registry.isActive(orgId)) revert OrgInactive();
    }

    function _requirePayrollAdminOrController(bytes32 orgId) internal view {
        if (
            !registry.hasRole(orgId, ROLE_PAYROLL_ADMIN, msg.sender)
                && !registry.hasRole(orgId, ROLE_CONTROLLER, msg.sender)
        ) revert NotAuthorized();
        if (!registry.isActive(orgId)) revert OrgInactive();
    }

    function setPolicy(
        bytes32 orgId,
        bytes32 policyId,
        bytes32 policyVersion,
        externalEuint64 encryptedBudget,
        externalEuint64 encryptedCap,
        bytes calldata inputProof
    ) external {
        _requireController(orgId);
        policyEngine.requireActive(orgId, policyId, policyVersion);
        euint64 budget = FHE.fromExternal(encryptedBudget, inputProof);
        euint64 cap = FHE.fromExternal(encryptedCap, inputProof);
        _policy[orgId] = PolicyCfg({
            policyId: policyId,
            policyVersion: policyVersion,
            budget: budget,
            cap: cap,
            set: true
        });
        FHE.allowThis(budget);
        FHE.allow(budget, registry.ownerOf(orgId));
        FHE.allowThis(cap);
        FHE.allow(cap, registry.ownerOf(orgId));
        emit PolicySet(orgId, policyId, policyVersion, FHE.toBytes32(budget), FHE.toBytes32(cap));
    }

    function createBatch(
        bytes32 orgId,
        bytes32 period,
        address[] calldata recipients,
        externalEuint64[] calldata encryptedAmounts,
        bytes calldata inputProof
    ) external returns (uint256 batchId) {
        _requirePayrollAdminOrController(orgId);
        PolicyCfg storage cfg = _policy[orgId];
        if (!cfg.set) revert PolicyNotSet();
        if (period == bytes32(0)) revert InvalidInput();
        uint256 n = recipients.length;
        if (n == 0 || n > MAX_ENTRIES || encryptedAmounts.length != n) revert InvalidInput();

        batchId = ++batchCount;
        Batch storage b = _batches[batchId];
        b.orgId = orgId;
        b.period = period;
        b.policyId = cfg.policyId;
        b.policyVersion = cfg.policyVersion;
        b.state = BatchState.Created;
        b.creator = msg.sender;
        b.entryCount = uint32(n);

        euint64[] memory vals = new euint64[](n);
        for (uint256 i = 0; i < n; ++i) {
            if (recipients[i] == address(0)) revert InvalidInput();
            euint64 amount = FHE.fromExternal(encryptedAmounts[i], inputProof);
            vals[i] = amount;
            b.recipients[i] = recipients[i];
            b.amounts[i] = amount;
            FHE.allowThis(amount);
        }

        euint64 total = FHE.sum(vals);
        ebool budgetOk = FHE.le(total, cfg.budget);
        ebool capOk = FHE.asEbool(true);
        for (uint256 i = 0; i < n; ++i) {
            capOk = FHE.and(capOk, FHE.le(vals[i], cfg.cap));
        }

        b.total = total;
        b.budgetOk = budgetOk;
        b.capOk = capOk;
        FHE.allowThis(total);
        FHE.allowThis(budgetOk);
        FHE.allowThis(capOk);
        // These boolean verdicts are intentionally publicly decryptable: the client obtains a KMS-signed proof and
        // submits it to finalizePolicyVerdict. Financial amounts remain encrypted.
        FHE.makePubliclyDecryptable(budgetOk);
        FHE.makePubliclyDecryptable(capOk);

        emit BatchCreated(batchId, orgId, msg.sender, period, cfg.policyId, cfg.policyVersion, uint32(n), FHE.toBytes32(total));
    }

    function finalizePolicyVerdict(
        uint256 batchId,
        bytes calldata budgetClear,
        bytes calldata budgetProof,
        bytes calldata capClear,
        bytes calldata capProof
    ) external {
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.Created) revert InvalidState();

        bytes32[] memory hBudget = new bytes32[](1);
        hBudget[0] = FHE.toBytes32(b.budgetOk);
        FHE.checkSignatures(hBudget, budgetClear, budgetProof);

        bytes32[] memory hCap = new bytes32[](1);
        hCap[0] = FHE.toBytes32(b.capOk);
        FHE.checkSignatures(hCap, capClear, capProof);

        (bool budgetPassed) = abi.decode(budgetClear, (bool));
        (bool capPassed) = abi.decode(capClear, (bool));
        b.budgetPassed = budgetPassed;
        b.capPassed = capPassed;
        b.verdictFinalized = true;
        b.state = (budgetPassed && capPassed) ? BatchState.PolicyChecked : BatchState.PolicyFailed;

        auditRegistry.recordEvidence(
            b.orgId,
            MODULE_PAYROLL,
            bytes32(batchId),
            EVIDENCE_POLICY,
            b.policyVersion,
            keccak256(abi.encode(batchId, budgetPassed, capPassed)),
            FHE.toBytes32(b.total)
        );
        emit PolicyVerdictFinalized(batchId, budgetPassed, capPassed, b.policyVersion);
    }

    function requestBatchApproval(uint256 batchId) external returns (uint256 requestId) {
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.PolicyChecked) revert InvalidState();
        _requirePayrollAdminOrController(b.orgId);
        bytes32 payloadHash = keccak256(
            abi.encode(batchId, FHE.toBytes32(b.total), b.policyId, b.policyVersion)
        );
        requestId = approvalManager.createRequest(
            b.orgId, MODULE_PAYROLL, bytes32(batchId), payloadHash, 2, 72 hours
        );
        b.approvalRequestId = requestId;
        b.state = BatchState.PendingApproval;
        emit BatchApprovalRequested(batchId, requestId);
    }

    /// @notice Releases up to SETTLE_CHUNK_SIZE encrypted entries per transaction.
    /// @dev Call repeatedly until it returns 0. Each transaction resets Zama's transient HCU depth
    ///      meter, so 24 entries settle in 3 transactions instead of hitting HCUTransactionDepthLimitExceeded.
    /// @return remaining Entries still awaiting release (0 when the batch reaches Settled).
    function settleBatch(uint256 batchId) external returns (uint32 remaining) {
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.PendingApproval) revert InvalidState();
        _requireController(b.orgId);
        if (!approvalManager.isApproved(b.approvalRequestId)) revert NotAuthorized();

        uint32 n = b.entryCount;
        uint32 start = b.settledCount;
        uint32 end = start + SETTLE_CHUNK_SIZE;
        if (end > n) end = n;
        for (uint256 i = start; i < end; ++i) {
            euint64 amount = b.amounts[i];
            FHE.allowTransient(amount, address(treasury));
            treasury.release(b.orgId, b.recipients[i], amount);
        }
        b.settledCount = end;
        remaining = n - end;

        if (remaining == 0) {
            b.state = BatchState.Settled;
            auditRegistry.recordEvidence(
                b.orgId,
                MODULE_PAYROLL,
                bytes32(batchId),
                EVIDENCE_SETTLED,
                b.policyVersion,
                keccak256(abi.encode(batchId, b.approvalRequestId, FHE.toBytes32(b.total))),
                FHE.toBytes32(b.total)
            );
            emit BatchSettled(batchId, FHE.toBytes32(b.total), n);
        } else {
            emit BatchSettlementProgress(batchId, end, n);
        }
    }

    /// @notice Grants user-decryption ACL access to the batch aggregate only (never individual entries).
    function grantDisclosure(uint256 batchId, address grantee) external {
        Batch storage b = _batches[batchId];
        if (b.state == BatchState.None) revert InvalidState();
        _requireController(b.orgId);
        if (grantee == address(0)) revert InvalidInput();
        FHE.allow(b.total, grantee);
        b.totalDisclosed = true;
        auditRegistry.recordEvidence(
            b.orgId,
            MODULE_PAYROLL,
            bytes32(batchId),
            EVIDENCE_DISCLOSURE,
            b.policyVersion,
            keccak256(abi.encode(batchId, grantee)),
            FHE.toBytes32(b.total)
        );
        emit DisclosureGranted(batchId, grantee, FHE.toBytes32(b.total));
    }

    function canUserDecryptTotal(uint256 batchId, address account) external view returns (bool) {
        Batch storage b = _batches[batchId];
        if (b.state == BatchState.None) return false;
        return FHE.isUserDecryptable(FHE.toBytes32(b.total), account, address(this));
    }

    function getPolicy(bytes32 orgId)
        external
        view
        returns (bytes32 policyId, bytes32 policyVersion, bool set, bytes32 budgetHandle, bytes32 capHandle)
    {
        PolicyCfg storage cfg = _policy[orgId];
        return (
            cfg.policyId,
            cfg.policyVersion,
            cfg.set,
            cfg.set ? FHE.toBytes32(cfg.budget) : bytes32(0),
            cfg.set ? FHE.toBytes32(cfg.cap) : bytes32(0)
        );
    }

    function getBatchMeta(uint256 batchId)
        external
        view
        returns (
            bytes32 orgId,
            address creator,
            BatchState state,
            uint32 entryCount,
            bytes32 period,
            bytes32 policyId,
            bytes32 policyVersion,
            bytes32 totalHandle,
            bytes32 budgetOkHandle,
            bytes32 capOkHandle,
            bool budgetPassed,
            bool capPassed,
            bool verdictFinalized,
            uint256 approvalRequestId,
            bool totalDisclosed,
            uint32 settledCount
        )
    {
        Batch storage b = _batches[batchId];
        return (
            b.orgId,
            b.creator,
            b.state,
            b.entryCount,
            b.period,
            b.policyId,
            b.policyVersion,
            b.state == BatchState.None ? bytes32(0) : FHE.toBytes32(b.total),
            b.state == BatchState.None ? bytes32(0) : FHE.toBytes32(b.budgetOk),
            b.state == BatchState.None ? bytes32(0) : FHE.toBytes32(b.capOk),
            b.budgetPassed,
            b.capPassed,
            b.verdictFinalized,
            b.approvalRequestId,
            b.totalDisclosed,
            b.settledCount
        );
    }

    function getBatchEntry(uint256 batchId, uint256 index)
        external
        view
        returns (address recipient, bytes32 amountHandle)
    {
        Batch storage b = _batches[batchId];
        if (b.state == BatchState.None || index >= b.entryCount) revert InvalidInput();
        return (b.recipients[index], FHE.toBytes32(b.amounts[index]));
    }
}
