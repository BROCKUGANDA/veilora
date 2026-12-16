// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, ebool, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaMultiChainConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { VeilOrganizationRegistry } from "./VeilOrganizationRegistry.sol";
import { VeilPolicyEngine } from "./VeilPolicyEngine.sol";
import { VeilApprovalManager } from "./VeilApprovalManager.sol";
import { VeilAuditRegistry } from "./VeilAuditRegistry.sol";
import { VeilConfidentialTreasury } from "./VeilConfidentialTreasury.sol";

/// @title VeilGrantManager
/// @notice Confidential grant allocations: encrypted ceilings/allocations, homomorphic ceiling verdict, 2-of-2 approval and disbursement.
contract VeilGrantManager is ZamaMultiChainConfig {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");
    bytes32 public constant MODULE_GRANTS = keccak256("grants");
    bytes32 public constant EVIDENCE_DISBURSED = keccak256("grant_disbursed");

    struct Program {
        bytes32 orgId;
        bytes32 policyId;
        bytes32 policyVersion;
        euint64 ceiling;
        bool exists;
        bool active;
    }

    enum GrantState {
        None,
        PendingApproval,
        Approved,
        Rejected,
        Disbursed
    }

    struct Grant {
        bytes32 orgId;
        bytes32 programId;
        address recipient;
        uint256 approvalRequestId;
        GrantState state;
        euint64 allocation;
        ebool withinCeiling;
        bool verdictFinalized;
        bool ceilingPassed;
    }

    VeilOrganizationRegistry public immutable registry;
    VeilPolicyEngine public immutable policyEngine;
    VeilApprovalManager public immutable approvalManager;
    VeilAuditRegistry public immutable auditRegistry;
    VeilConfidentialTreasury public immutable treasury;

    mapping(bytes32 => mapping(bytes32 => Program)) private _programs;
    mapping(uint256 => Grant) private _grants;
    uint256 public grantCount;

    event ProgramCreated(
        bytes32 indexed orgId,
        bytes32 indexed programId,
        bytes32 indexed policyVersion,
        bytes32 ceilingHandle
    );
    event GrantRequested(
        uint256 indexed grantId,
        bytes32 indexed orgId,
        bytes32 indexed programId,
        address recipient,
        bytes32 allocationHandle,
        bytes32 withinCeilingHandle,
        uint256 approvalRequestId
    );
    event GrantVerdictFinalized(uint256 indexed grantId, bool ok);
    event GrantDisbursed(uint256 indexed grantId, bytes32 allocationHandle);

    error NotAuthorized();
    error InvalidInput();
    error InvalidState();
    error OrgInactive();
    error ProgramNotFound();
    error GrantNotFound();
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

    function createProgram(
        bytes32 orgId,
        bytes32 programId,
        bytes32 policyId,
        bytes32 policyVersion,
        externalEuint64 encryptedCeiling,
        bytes calldata inputProof
    ) external {
        _requireController(orgId);
        if (programId == bytes32(0)) revert InvalidInput();
        Program storage p = _programs[orgId][programId];
        if (p.exists) revert InvalidState();
        policyEngine.requireActive(orgId, policyId, policyVersion);

        euint64 ceiling = FHE.fromExternal(encryptedCeiling, inputProof);
        p.orgId = orgId;
        p.policyId = policyId;
        p.policyVersion = policyVersion;
        p.ceiling = ceiling;
        p.exists = true;
        p.active = true;
        FHE.allowThis(ceiling);
        FHE.allow(ceiling, registry.ownerOf(orgId));
        emit ProgramCreated(orgId, programId, policyVersion, FHE.toBytes32(ceiling));
    }

    function requestGrant(
        bytes32 orgId,
        bytes32 programId,
        address recipient,
        externalEuint64 encryptedAllocation,
        bytes calldata inputProof
    ) external returns (uint256 grantId) {
        _requireController(orgId);
        if (recipient == address(0)) revert InvalidInput();
        Program storage p = _programs[orgId][programId];
        if (!p.exists || !p.active) revert ProgramNotFound();

        euint64 allocation = FHE.fromExternal(encryptedAllocation, inputProof);
        ebool withinCeiling = FHE.le(allocation, p.ceiling);
        FHE.allowThis(allocation);
        FHE.allow(allocation, recipient);
        FHE.allowThis(withinCeiling);
        FHE.makePubliclyDecryptable(withinCeiling);

        grantId = ++grantCount;
        uint256 reqId = approvalManager.createRequest(
            orgId,
            MODULE_GRANTS,
            bytes32(grantId),
            keccak256(abi.encode(grantId, orgId, programId, recipient, FHE.toBytes32(allocation))),
            2,
            72 hours
        );

        Grant storage g = _grants[grantId];
        g.orgId = orgId;
        g.programId = programId;
        g.recipient = recipient;
        g.approvalRequestId = reqId;
        g.state = GrantState.PendingApproval;
        g.allocation = allocation;
        g.withinCeiling = withinCeiling;

        emit GrantRequested(
            grantId,
            orgId,
            programId,
            recipient,
            FHE.toBytes32(allocation),
            FHE.toBytes32(withinCeiling),
            reqId
        );
    }

    function finalizeCeilingVerdict(uint256 grantId, bytes calldata abiEncodedClearTexts, bytes calldata proof)
        external
    {
        Grant storage g = _grants[grantId];
        if (g.state != GrantState.PendingApproval) revert InvalidState();
        if (g.verdictFinalized) revert InvalidState();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(g.withinCeiling);
        FHE.checkSignatures(handles, abiEncodedClearTexts, proof);
        (bool ok) = abi.decode(abiEncodedClearTexts, (bool));

        g.verdictFinalized = true;
        g.ceilingPassed = ok;
        g.state = ok ? GrantState.Approved : GrantState.Rejected;
        emit GrantVerdictFinalized(grantId, ok);
    }

    function disburseGrant(uint256 grantId) external {
        Grant storage g = _grants[grantId];
        if (g.state == GrantState.None) revert GrantNotFound();
        if (g.state != GrantState.Approved) revert InvalidState();
        _requireController(g.orgId);
        if (!approvalManager.isApproved(g.approvalRequestId)) revert NotAuthorized();

        g.state = GrantState.Disbursed;
        FHE.allowTransient(g.allocation, address(treasury));
        treasury.release(g.orgId, g.recipient, g.allocation);

        auditRegistry.recordEvidence(
            g.orgId,
            MODULE_GRANTS,
            bytes32(grantId),
            EVIDENCE_DISBURSED,
            _programs[g.orgId][g.programId].policyVersion,
            keccak256(abi.encode(grantId, g.recipient, g.approvalRequestId)),
            FHE.toBytes32(g.allocation)
        );
        emit GrantDisbursed(grantId, FHE.toBytes32(g.allocation));
    }

    function getProgram(bytes32 orgId, bytes32 programId)
        external
        view
        returns (bytes32 policyId, bytes32 policyVersion, bytes32 ceilingHandle, bool exists, bool active)
    {
        Program storage p = _programs[orgId][programId];
        return (
            p.policyId,
            p.policyVersion,
            p.exists ? FHE.toBytes32(p.ceiling) : bytes32(0),
            p.exists,
            p.active
        );
    }

    function getGrant(uint256 grantId)
        external
        view
        returns (
            bytes32 orgId,
            bytes32 programId,
            address recipient,
            uint256 approvalRequestId,
            GrantState state,
            bytes32 allocationHandle,
            bytes32 withinCeilingHandle,
            bool verdictFinalized,
            bool ceilingPassed
        )
    {
        Grant storage g = _grants[grantId];
        return (
            g.orgId,
            g.programId,
            g.recipient,
            g.approvalRequestId,
            g.state,
            g.state == GrantState.None ? bytes32(0) : FHE.toBytes32(g.allocation),
            g.state == GrantState.None ? bytes32(0) : FHE.toBytes32(g.withinCeiling),
            g.verdictFinalized,
            g.ceilingPassed
        );
    }
}
