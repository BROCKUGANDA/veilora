// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, ebool, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaMultiChainConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { VeilOrganizationRegistry } from "./VeilOrganizationRegistry.sol";
import { VeilPolicyEngine } from "./VeilPolicyEngine.sol";
import { VeilApprovalManager } from "./VeilApprovalManager.sol";
import { VeilAuditRegistry } from "./VeilAuditRegistry.sol";
import { VeilConfidentialToken } from "./VeilConfidentialToken.sol";

/// @title VeilConfidentialTreasury
/// @notice Per-organization encrypted treasury: encrypted record, encrypted budget, policy-bound withdrawals and disclosures.
contract VeilConfidentialTreasury is ZamaMultiChainConfig {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");
    bytes32 public constant ROLE_SECURITY_ADMIN = keccak256("VEIL_SECURITY_ADMIN");
    bytes32 public constant MODULE_TREASURY = keccak256("treasury");
    bytes32 public constant EVIDENCE_DISCLOSURE = keccak256("disclosure");
    bytes32 public constant EVIDENCE_WITHDRAWAL = keccak256("withdrawal");

    struct PendingWithdrawal {
        bytes32 orgId;
        address to;
        euint64 amount;
        bool executed;
    }

    VeilConfidentialToken public immutable token;
    VeilOrganizationRegistry public immutable registry;
    VeilPolicyEngine public immutable policyEngine;
    VeilApprovalManager public immutable approvalManager;
    VeilAuditRegistry public immutable auditRegistry;

    address public governor;
    mapping(bytes32 => euint64) private _records;
    mapping(bytes32 => euint64) private _budgets;
    mapping(bytes32 => bytes32) public budgetPolicyId;
    mapping(bytes32 => bytes32) public budgetVersion;
    mapping(bytes32 => bool) public hasBudget;
    mapping(bytes32 => ebool) private _lastHeadroom;
    mapping(bytes32 => bool) public lastHeadroomOk;
    mapping(address => bool) public spenders;
    mapping(uint256 => PendingWithdrawal) private _withdrawals;
    uint256 public withdrawalNonce;

    event SpenderUpdated(address indexed spender, bool allowed);
    event BudgetSet(
        bytes32 indexed orgId, bytes32 indexed policyId, bytes32 indexed policyVersion, bytes32 budgetHandle
    );
    event TreasuryFunded(bytes32 indexed orgId, bytes32 recordHandle);
    event TreasuryReleased(bytes32 indexed orgId, address indexed to, bytes32 recordHandle);
    event WithdrawalRequested(uint256 indexed requestId, bytes32 indexed orgId, address indexed to, bytes32 amountHandle);
    event WithdrawalExecuted(uint256 indexed requestId, bytes32 indexed orgId, address indexed to);
    event HeadroomEvaluationRequested(
        bytes32 indexed orgId, bytes32 verdictHandle, bytes32 indexed policyId, bytes32 indexed policyVersion
    );
    event HeadroomVerified(bytes32 indexed orgId, bool ok);
    event DisclosureGranted(
        bytes32 indexed orgId, address indexed grantee, uint64 expiresAt, bytes32 recordHandle
    );

    error NotAuthorized();
    error InvalidInput();
    error InvalidState();
    error OrgInactive();
    error AclSenderNotAllowed();
    error WithdrawalNotFound();

    modifier onlySpender() {
        if (!spenders[msg.sender]) revert NotAuthorized();
        _;
    }

    constructor(
        address token_,
        address registry_,
        address policyEngine_,
        address approvalManager_,
        address auditRegistry_
    ) {
        token = VeilConfidentialToken(token_);
        registry = VeilOrganizationRegistry(registry_);
        policyEngine = VeilPolicyEngine(policyEngine_);
        approvalManager = VeilApprovalManager(approvalManager_);
        auditRegistry = VeilAuditRegistry(auditRegistry_);
        governor = msg.sender;
    }

    function setSpender(address spender, bool allowed) external {
        if (msg.sender != governor) revert NotAuthorized();
        if (spender == address(0)) revert InvalidInput();
        spenders[spender] = allowed;
        emit SpenderUpdated(spender, allowed);
    }

    function _requireController(bytes32 orgId) internal view {
        if (!registry.hasRole(orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        if (!registry.isActive(orgId)) revert OrgInactive();
    }

    function _recordOf(bytes32 orgId) internal returns (euint64) {
        if (!FHE.isInitialized(_records[orgId])) return FHE.asEuint64(0);
        return _records[orgId];
    }

    function _storeRecord(bytes32 orgId, euint64 value) internal {
        _records[orgId] = value;
        FHE.allowThis(value);
        FHE.allow(value, registry.ownerOf(orgId));
    }

    function setBudget(
        bytes32 orgId,
        bytes32 policyId,
        bytes32 policyVersion,
        externalEuint64 encryptedBudget,
        bytes calldata inputProof
    ) external {
        _requireController(orgId);
        policyEngine.requireActive(orgId, policyId, policyVersion);
        euint64 budget = FHE.fromExternal(encryptedBudget, inputProof);
        _budgets[orgId] = budget;
        hasBudget[orgId] = true;
        budgetPolicyId[orgId] = policyId;
        budgetVersion[orgId] = policyVersion;
        FHE.allowThis(budget);
        FHE.allow(budget, registry.ownerOf(orgId));
        emit BudgetSet(orgId, policyId, policyVersion, FHE.toBytes32(budget));
    }

    function fund(bytes32 orgId, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        _requireController(orgId);
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowThis(amount);
        FHE.allowTransient(amount, address(token));
        euint64 moved = token.confidentialTransferFrom(msg.sender, address(this), amount);
        euint64 newRecord = FHE.add(_recordOf(orgId), moved);
        _storeRecord(orgId, newRecord);
        emit TreasuryFunded(orgId, FHE.toBytes32(newRecord));
    }

    /// @notice Settlement modules call this with an internally held encrypted amount after granting transitively ACL access.
    function release(bytes32 orgId, address to, euint64 amount) external onlySpender returns (euint64 moved) {
        if (to == address(0)) revert InvalidInput();
        if (!registry.isActive(orgId)) revert OrgInactive();
        if (!FHE.isSenderAllowed(amount)) revert AclSenderNotAllowed();
        FHE.allowTransient(amount, address(token));
        moved = token.confidentialTransferFrom(address(this), to, amount);
        FHE.allowTransient(moved, msg.sender);
        euint64 newRecord = FHE.sub(_recordOf(orgId), moved);
        _storeRecord(orgId, newRecord);
        emit TreasuryReleased(orgId, to, FHE.toBytes32(newRecord));
    }

    function proposeWithdrawal(
        bytes32 orgId,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof,
        uint8 requiredCount
    ) external returns (uint256 requestId) {
        _requireController(orgId);
        if (to == address(0)) revert InvalidInput();
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowThis(amount);
        uint256 nonce = withdrawalNonce++;
        bytes32 opId = keccak256(abi.encode(orgId, to, nonce));
        bytes32 payloadHash = keccak256(abi.encode(orgId, to, nonce, FHE.toBytes32(amount)));
        requestId = approvalManager.createRequest(
            orgId, MODULE_TREASURY, opId, payloadHash, requiredCount, 72 hours
        );
        _withdrawals[requestId] = PendingWithdrawal({
            orgId: orgId,
            to: to,
            amount: amount,
            executed: false
        });
        emit WithdrawalRequested(requestId, orgId, to, FHE.toBytes32(amount));
    }

    function executeWithdrawal(uint256 requestId) external {
        PendingWithdrawal storage w = _withdrawals[requestId];
        if (w.orgId == bytes32(0)) revert WithdrawalNotFound();
        if (w.executed) revert InvalidState();
        if (!registry.hasRole(w.orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        if (!approvalManager.isApproved(requestId)) revert NotAuthorized();
        if (!registry.isActive(w.orgId)) revert OrgInactive();

        w.executed = true;
        FHE.allowTransient(w.amount, address(token));
        euint64 moved = token.confidentialTransferFrom(address(this), w.to, w.amount);
        euint64 newRecord = FHE.sub(_recordOf(w.orgId), moved);
        _storeRecord(w.orgId, newRecord);
        auditRegistry.recordEvidence(
            w.orgId,
            MODULE_TREASURY,
            bytes32(requestId),
            EVIDENCE_WITHDRAWAL,
            budgetVersion[w.orgId],
            keccak256(abi.encode(requestId, w.to)),
            FHE.toBytes32(newRecord)
        );
        emit WithdrawalExecuted(requestId, w.orgId, w.to);
    }

    function evaluateHeadroom(bytes32 orgId, bytes32 policyId, bytes32 policyVersion) external {
        _requireController(orgId);
        policyEngine.requireActive(orgId, policyId, policyVersion);
        if (!hasBudget[orgId]) revert InvalidState();
        ebool verdict = FHE.le(_recordOf(orgId), _budgets[orgId]);
        _lastHeadroom[orgId] = verdict;
        FHE.allowThis(verdict);
        FHE.makePubliclyDecryptable(verdict);
        emit HeadroomEvaluationRequested(orgId, FHE.toBytes32(verdict), policyId, policyVersion);
    }

    function verifyHeadroom(bytes32 orgId, bytes calldata abiEncodedClearTexts, bytes calldata decryptionProof)
        external
    {
        if (!FHE.isInitialized(_lastHeadroom[orgId])) revert InvalidState();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_lastHeadroom[orgId]);
        FHE.checkSignatures(handles, abiEncodedClearTexts, decryptionProof);
        (bool ok) = abi.decode(abiEncodedClearTexts, (bool));
        lastHeadroomOk[orgId] = ok;
        emit HeadroomVerified(orgId, ok);
    }

    /// @notice Grants user-decryption ACL access to the org's encrypted treasury record (and optionally budget).
    /// @dev ACL grants are persistent on-chain; `expiresAt` is recorded governance metadata (never claim retroactive revocation).
    function grantDisclosure(bytes32 orgId, address grantee, uint64 expiresAt, bool grantBudget) external {
        _requireController(orgId);
        if (grantee == address(0) || expiresAt <= block.timestamp) revert InvalidInput();
        if (!FHE.isInitialized(_records[orgId])) revert InvalidState();
        FHE.allow(_records[orgId], grantee);
        if (grantBudget && hasBudget[orgId]) {
            FHE.allow(_budgets[orgId], grantee);
        }
        auditRegistry.recordEvidence(
            orgId,
            MODULE_TREASURY,
            keccak256(abi.encode(orgId, grantee, expiresAt)),
            EVIDENCE_DISCLOSURE,
            budgetVersion[orgId],
            keccak256(abi.encode(grantee, expiresAt, grantBudget)),
            FHE.toBytes32(_records[orgId])
        );
        emit DisclosureGranted(orgId, grantee, expiresAt, FHE.toBytes32(_records[orgId]));
    }

    function recordHandleOf(bytes32 orgId) external view returns (bytes32) {
        if (!FHE.isInitialized(_records[orgId])) return bytes32(0);
        return FHE.toBytes32(_records[orgId]);
    }

    function budgetHandleOf(bytes32 orgId) external view returns (bytes32) {
        if (!hasBudget[orgId] || !FHE.isInitialized(_budgets[orgId])) return bytes32(0);
        return FHE.toBytes32(_budgets[orgId]);
    }

    function lastHeadroomHandleOf(bytes32 orgId) external view returns (bytes32) {
        if (!FHE.isInitialized(_lastHeadroom[orgId])) return bytes32(0);
        return FHE.toBytes32(_lastHeadroom[orgId]);
    }
}
