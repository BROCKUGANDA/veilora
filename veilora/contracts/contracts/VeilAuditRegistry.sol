// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title VeilAuditRegistry
/// @notice Append-only public verification metadata. Only hashes, handles and references — never plaintext financial values.
contract VeilAuditRegistry {
    struct Evidence {
        bytes32 orgId;
        bytes32 module;
        bytes32 opId;
        bytes32 evidenceType;
        bytes32 policyVersion;
        bytes32 payloadHash;
        bytes32 refHandle;
        address actor;
        uint64 timestamp;
    }

    mapping(address => bool) public writers;
    mapping(uint256 => Evidence) private _evidence;
    uint256 public evidenceCount;
    address public governor;

    event EvidenceRecorded(
        uint256 indexed id,
        bytes32 indexed orgId,
        bytes32 indexed module,
        bytes32 opId,
        bytes32 evidenceType,
        bytes32 policyVersion,
        bytes32 payloadHash,
        bytes32 refHandle,
        address actor,
        uint64 timestamp
    );
    event WriterUpdated(address indexed writer, bool allowed);

    error NotAuthorized();
    error InvalidInput();
    error EvidenceNotFound();

    constructor() {
        governor = msg.sender;
    }

    function setWriter(address writer, bool allowed) external {
        if (msg.sender != governor) revert NotAuthorized();
        if (writer == address(0)) revert InvalidInput();
        writers[writer] = allowed;
        emit WriterUpdated(writer, allowed);
    }

    function recordEvidence(
        bytes32 orgId,
        bytes32 module,
        bytes32 opId,
        bytes32 evidenceType,
        bytes32 policyVersion,
        bytes32 payloadHash,
        bytes32 refHandle
    ) external returns (uint256 id) {
        if (!writers[msg.sender]) revert NotAuthorized();
        if (orgId == bytes32(0) || module == bytes32(0) || opId == bytes32(0) || evidenceType == bytes32(0)) {
            revert InvalidInput();
        }
        id = ++evidenceCount;
        _evidence[id] = Evidence({
            orgId: orgId,
            module: module,
            opId: opId,
            evidenceType: evidenceType,
            policyVersion: policyVersion,
            payloadHash: payloadHash,
            refHandle: refHandle,
            actor: msg.sender,
            timestamp: uint64(block.timestamp)
        });
        emit EvidenceRecorded(
            id, orgId, module, opId, evidenceType, policyVersion, payloadHash, refHandle, msg.sender, uint64(block.timestamp)
        );
    }

    function getEvidence(uint256 id) external view returns (Evidence memory) {
        if (id == 0 || id > evidenceCount) revert EvidenceNotFound();
        return _evidence[id];
    }
}
