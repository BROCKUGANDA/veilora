// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { VeilOrganizationRegistry } from "./VeilOrganizationRegistry.sol";

/// @title VeilPolicyEngine
/// @notice Immutable policy-version registry. Domain contracts pin operations to an active policy version hash.
contract VeilPolicyEngine {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");

    struct PolicyVersion {
        bool exists;
        bool active;
        bytes32 rulesHash;
        uint64 createdAt;
    }

    VeilOrganizationRegistry public immutable registry;
    mapping(bytes32 => mapping(bytes32 => mapping(bytes32 => PolicyVersion))) private _versions;

    event PolicyVersionRegistered(
        bytes32 indexed orgId, bytes32 indexed policyId, bytes32 indexed version, bytes32 rulesHash
    );
    event PolicyActiveChanged(bytes32 indexed orgId, bytes32 indexed policyId, bytes32 indexed version, bool active);

    error NotAuthorized();
    error InvalidInput();
    error PolicyExists();
    error PolicyNotFound();
    error PolicyNotActive(bytes32 policyId, bytes32 version);

    constructor(address registry_) {
        registry = VeilOrganizationRegistry(registry_);
    }

    modifier onlyController(bytes32 orgId) {
        if (!registry.hasRole(orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        _;
    }

    function registerPolicyVersion(bytes32 orgId, bytes32 policyId, bytes32 version, bytes32 rulesHash)
        external
        onlyController(orgId)
    {
        if (policyId == bytes32(0) || version == bytes32(0) || rulesHash == bytes32(0)) revert InvalidInput();
        PolicyVersion storage p = _versions[orgId][policyId][version];
        if (p.exists) revert PolicyExists();
        p.exists = true;
        p.active = true;
        p.rulesHash = rulesHash;
        p.createdAt = uint64(block.timestamp);
        emit PolicyVersionRegistered(orgId, policyId, version, rulesHash);
    }

    function setPolicyActive(bytes32 orgId, bytes32 policyId, bytes32 version, bool active)
        external
        onlyController(orgId)
    {
        PolicyVersion storage p = _versions[orgId][policyId][version];
        if (!p.exists) revert PolicyNotFound();
        p.active = active;
        emit PolicyActiveChanged(orgId, policyId, version, active);
    }

    function requireActive(bytes32 orgId, bytes32 policyId, bytes32 version)
        external
        view
        returns (bytes32 rulesHash)
    {
        PolicyVersion storage p = _versions[orgId][policyId][version];
        if (!p.exists || !p.active) revert PolicyNotActive(policyId, version);
        return p.rulesHash;
    }

    function getPolicyVersion(bytes32 orgId, bytes32 policyId, bytes32 version)
        external
        view
        returns (bool exists, bool active, bytes32 rulesHash, uint64 createdAt)
    {
        PolicyVersion storage p = _versions[orgId][policyId][version];
        return (p.exists, p.active, p.rulesHash, p.createdAt);
    }
}
