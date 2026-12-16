// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, ebool, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaMultiChainConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { VeilOrganizationRegistry } from "./VeilOrganizationRegistry.sol";
import { VeilAuditRegistry } from "./VeilAuditRegistry.sol";

/// @title VeilPolicyGuard
/// @notice On-chain agent mandates with encrypted spend/tx limits, homomorphic pre-authorization, replay protection and revocation.
contract VeilPolicyGuard is ZamaMultiChainConfig {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");
    bytes32 public constant ROLE_SECURITY_ADMIN = keccak256("VEIL_SECURITY_ADMIN");
    bytes32 public constant EVIDENCE_AGENT_EXECUTION = keccak256("agent_execution");

    enum MandateStatus {
        None,
        Active,
        Paused,
        Revoked
    }

    struct Mandate {
        bytes32 orgId;
        address agent;
        bytes32 opsBitmap;
        MandateStatus status;
        uint64 expiresAt;
        euint64 spendLimit;
        euint64 txLimit;
        euint64 spent;
    }

    struct PendingAuth {
        uint256 mandateId;
        euint64 amount;
        ebool ok;
        bool exists;
        bool finalized;
        bool allowed;
        bool consumed;
    }

    VeilOrganizationRegistry public immutable registry;
    VeilAuditRegistry public immutable auditRegistry;

    mapping(uint256 => Mandate) private _mandates;
    mapping(bytes32 => PendingAuth) private _auths;
    uint256 public mandateCount;

    event MandateRegistered(
        uint256 indexed mandateId, bytes32 indexed orgId, address indexed agent, bytes32 opsBitmap, uint64 expiresAt
    );
    event MandateStatusChanged(uint256 indexed mandateId, MandateStatus status);
    event PreauthorizationRequested(bytes32 indexed opId, uint256 indexed mandateId, bytes32 okHandle);
    event PreauthorizationFinalized(bytes32 indexed opId, bool allowed);
    event AgentExecutionRecorded(bytes32 indexed opId, uint256 indexed mandateId, bytes32 spentHandle);

    error NotAuthorized();
    error InvalidInput();
    error InvalidState();
    error OrgInactive();
    error MandateNotFound();
    error MandateNotActive();
    error MandateExpired();
    error ActionNotPermitted();
    error OpAlreadyUsed();
    error PendingAuthNotFound();
    error PreauthNotAllowed();

    constructor(address registry_, address auditRegistry_) {
        registry = VeilOrganizationRegistry(registry_);
        auditRegistry = VeilAuditRegistry(auditRegistry_);
    }

    function _requireController(bytes32 orgId) internal view {
        if (!registry.hasRole(orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        if (!registry.isActive(orgId)) revert OrgInactive();
    }

    function registerMandate(
        bytes32 orgId,
        address agent,
        bytes32 opsBitmap,
        uint64 expiresAt,
        externalEuint64 encryptedSpendLimit,
        externalEuint64 encryptedTxLimit,
        bytes calldata inputProof
    ) external returns (uint256 mandateId) {
        _requireController(orgId);
        if (agent == address(0) || expiresAt <= block.timestamp) revert InvalidInput();
        euint64 spendLimit = FHE.fromExternal(encryptedSpendLimit, inputProof);
        euint64 txLimit = FHE.fromExternal(encryptedTxLimit, inputProof);
        mandateId = ++mandateCount;
        Mandate storage m = _mandates[mandateId];
        m.orgId = orgId;
        m.agent = agent;
        m.opsBitmap = opsBitmap;
        m.status = MandateStatus.Active;
        m.expiresAt = expiresAt;
        m.spendLimit = spendLimit;
        m.txLimit = txLimit;
        FHE.allowThis(spendLimit);
        FHE.allow(spendLimit, registry.ownerOf(orgId));
        FHE.allowThis(txLimit);
        FHE.allow(txLimit, registry.ownerOf(orgId));
        emit MandateRegistered(mandateId, orgId, agent, opsBitmap, expiresAt);
    }

    function preauthorize(
        bytes32 opId,
        uint256 mandateId,
        uint8 actionIndex,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external {
        if (opId == bytes32(0)) revert InvalidInput();
        Mandate storage m = _mandates[mandateId];
        if (m.status == MandateStatus.None) revert MandateNotFound();
        if (m.status != MandateStatus.Active) revert MandateNotActive();
        if (block.timestamp >= m.expiresAt) revert MandateExpired();
        if (actionIndex >= 256 || ((m.opsBitmap >> actionIndex) & bytes32(uint256(1))) == bytes32(0)) {
            revert ActionNotPermitted();
        }
        if (_auths[opId].exists) revert OpAlreadyUsed();

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        // No subtraction: compare spent + amount against spendLimit directly to avoid homomorphic underflow.
        ebool withinTx = FHE.le(amount, m.txLimit);
        ebool withinTotal = FHE.le(FHE.add(m.spent, amount), m.spendLimit);
        ebool ok = FHE.and(withinTx, withinTotal);

        PendingAuth storage pa = _auths[opId];
        pa.mandateId = mandateId;
        pa.amount = amount;
        pa.ok = ok;
        pa.exists = true;
        FHE.allowThis(amount);
        FHE.allowThis(ok);
        FHE.makePubliclyDecryptable(ok);
        emit PreauthorizationRequested(opId, mandateId, FHE.toBytes32(ok));
    }

    function finalizePreauthorization(bytes32 opId, bytes calldata abiEncodedClearTexts, bytes calldata proof)
        external
    {
        PendingAuth storage pa = _auths[opId];
        if (!pa.exists) revert PendingAuthNotFound();
        if (pa.finalized) revert InvalidState();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(pa.ok);
        FHE.checkSignatures(handles, abiEncodedClearTexts, proof);
        (bool allowed) = abi.decode(abiEncodedClearTexts, (bool));

        pa.finalized = true;
        pa.allowed = allowed;
        emit PreauthorizationFinalized(opId, allowed);
    }

    function consumePreauthorization(bytes32 opId) external {
        PendingAuth storage pa = _auths[opId];
        if (!pa.exists) revert PendingAuthNotFound();
        if (!pa.finalized) revert InvalidState();
        if (!pa.allowed) revert PreauthNotAllowed();
        if (pa.consumed) revert OpAlreadyUsed();
        Mandate storage m = _mandates[pa.mandateId];
        if (m.status != MandateStatus.Active) revert MandateNotActive();
        if (block.timestamp >= m.expiresAt) revert MandateExpired();

        pa.consumed = true;
        euint64 newSpent = FHE.add(m.spent, pa.amount);
        m.spent = newSpent;
        FHE.allowThis(newSpent);
        FHE.allow(newSpent, registry.ownerOf(m.orgId));
        auditRegistry.recordEvidence(
            m.orgId,
            keccak256("agents"),
            opId,
            EVIDENCE_AGENT_EXECUTION,
            bytes32(0),
            keccak256(abi.encode(opId, pa.mandateId, m.agent)),
            FHE.toBytes32(newSpent)
        );
        emit AgentExecutionRecorded(opId, pa.mandateId, FHE.toBytes32(newSpent));
    }

    function setMandateStatus(uint256 mandateId, MandateStatus newStatus) external {
        Mandate storage m = _mandates[mandateId];
        if (m.status == MandateStatus.None) revert MandateNotFound();
        if (newStatus == MandateStatus.None) revert InvalidInput();
        if (
            !registry.hasRole(m.orgId, ROLE_CONTROLLER, msg.sender)
                && !registry.hasRole(m.orgId, ROLE_SECURITY_ADMIN, msg.sender)
        ) revert NotAuthorized();
        if (m.status == MandateStatus.Revoked) revert InvalidState();
        if (newStatus == MandateStatus.Active && m.status != MandateStatus.Paused && m.status != MandateStatus.Active) {
            revert InvalidState();
        }
        m.status = newStatus;
        emit MandateStatusChanged(mandateId, newStatus);
    }

    function getMandate(uint256 mandateId)
        external
        view
        returns (
            bytes32 orgId,
            address agent,
            bytes32 opsBitmap,
            MandateStatus status,
            uint64 expiresAt,
            bytes32 spendLimitHandle,
            bytes32 txLimitHandle,
            bytes32 spentHandle
        )
    {
        Mandate storage m = _mandates[mandateId];
        if (m.status == MandateStatus.None) revert MandateNotFound();
        return (
            m.orgId,
            m.agent,
            m.opsBitmap,
            m.status,
            m.expiresAt,
            FHE.toBytes32(m.spendLimit),
            FHE.toBytes32(m.txLimit),
            FHE.isInitialized(m.spent) ? FHE.toBytes32(m.spent) : bytes32(0)
        );
    }

    function getPendingAuth(bytes32 opId)
        external
        view
        returns (uint256 mandateId, bytes32 okHandle, bool exists, bool finalized, bool allowed, bool consumed)
    {
        PendingAuth storage pa = _auths[opId];
        return (
            pa.mandateId,
            pa.exists ? FHE.toBytes32(pa.ok) : bytes32(0),
            pa.exists,
            pa.finalized,
            pa.allowed,
            pa.consumed
        );
    }
}
