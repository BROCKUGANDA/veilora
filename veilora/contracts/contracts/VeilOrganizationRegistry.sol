// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title VeilOrganizationRegistry
/// @notice On-chain organization identity, ownership, roles and emergency pause for VEILORA.
contract VeilOrganizationRegistry {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");
    bytes32 public constant ROLE_PAYROLL_ADMIN = keccak256("VEIL_PAYROLL_ADMIN");
    bytes32 public constant ROLE_APPROVER = keccak256("VEIL_APPROVER");
    bytes32 public constant ROLE_AUDITOR = keccak256("VEIL_AUDITOR");
    bytes32 public constant ROLE_SECURITY_ADMIN = keccak256("VEIL_SECURITY_ADMIN");

    struct Org {
        address owner;
        string name;
        bytes32 kind;
        bool paused;
        bool exists;
    }

    mapping(bytes32 => Org) private _orgs;
    mapping(bytes32 => mapping(bytes32 => mapping(address => bool))) private _roles;

    event OrganizationRegistered(bytes32 indexed orgId, address indexed owner, string name, bytes32 kind);
    event RoleGranted(bytes32 indexed orgId, bytes32 indexed role, address indexed account);
    event RoleRevoked(bytes32 indexed orgId, bytes32 indexed role, address indexed account);
    event OrganizationPausedChanged(bytes32 indexed orgId, bool paused);
    event OwnershipTransferred(bytes32 indexed orgId, address indexed previousOwner, address indexed newOwner);

    error OrgNotFound(bytes32 orgId);
    error OrgExists(bytes32 orgId);
    error NotAuthorized();
    error InvalidInput();

    modifier onlyOwner(bytes32 orgId) {
        Org storage o = _orgs[orgId];
        if (!o.exists) revert OrgNotFound(orgId);
        if (msg.sender != o.owner) revert NotAuthorized();
        _;
    }

    function registerOrganization(bytes32 orgId, string calldata name, bytes32 kind) external {
        if (orgId == bytes32(0) || bytes(name).length == 0) revert InvalidInput();
        if (_orgs[orgId].exists) revert OrgExists(orgId);
        _orgs[orgId] = Org({ owner: msg.sender, name: name, kind: kind, paused: false, exists: true });
        emit OrganizationRegistered(orgId, msg.sender, name, kind);
    }

    function grantRole(bytes32 orgId, bytes32 role, address account) external onlyOwner(orgId) {
        if (role == bytes32(0) || role == ROLE_OWNER_HASH() || account == address(0)) revert InvalidInput();
        _roles[orgId][role][account] = true;
        emit RoleGranted(orgId, role, account);
    }

    function revokeRole(bytes32 orgId, bytes32 role, address account) external onlyOwner(orgId) {
        if (account == address(0)) revert InvalidInput();
        _roles[orgId][role][account] = false;
        emit RoleRevoked(orgId, role, account);
    }

    /// @dev Ownership is tracked separately from role grants; this sentinel hash is never grantable.
    function ROLE_OWNER_HASH() internal pure returns (bytes32) {
        return keccak256("VEIL_OWNER");
    }

    function hasRole(bytes32 orgId, bytes32 role, address account) public view returns (bool) {
        Org storage o = _orgs[orgId];
        if (!o.exists) return false;
        if (account == o.owner) return true;
        return _roles[orgId][role][account];
    }

    function isOwner(bytes32 orgId, address account) external view returns (bool) {
        return _orgs[orgId].exists && _orgs[orgId].owner == account;
    }

    function setPaused(bytes32 orgId, bool paused) external {
        Org storage o = _orgs[orgId];
        if (!o.exists) revert OrgNotFound(orgId);
        if (msg.sender != o.owner && !hasRole(orgId, ROLE_SECURITY_ADMIN, msg.sender)) revert NotAuthorized();
        o.paused = paused;
        emit OrganizationPausedChanged(orgId, paused);
    }

    function transferOwnership(bytes32 orgId, address newOwner) external onlyOwner(orgId) {
        if (newOwner == address(0)) revert InvalidInput();
        address prev = _orgs[orgId].owner;
        _orgs[orgId].owner = newOwner;
        emit OwnershipTransferred(orgId, prev, newOwner);
    }

    function ownerOf(bytes32 orgId) external view returns (address) {
        Org storage o = _orgs[orgId];
        if (!o.exists) revert OrgNotFound(orgId);
        return o.owner;
    }

    function isActive(bytes32 orgId) external view returns (bool) {
        Org storage o = _orgs[orgId];
        return o.exists && !o.paused;
    }

    function getOrg(bytes32 orgId)
        external
        view
        returns (address owner, string memory name, bytes32 kind, bool paused, bool exists)
    {
        Org storage o = _orgs[orgId];
        return (o.owner, o.name, o.kind, o.paused, o.exists);
    }
}
