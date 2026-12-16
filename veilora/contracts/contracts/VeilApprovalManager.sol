// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { VeilOrganizationRegistry } from "./VeilOrganizationRegistry.sol";

/// @title VeilApprovalManager
/// @notice Multi-party approval requests with thresholds, expiry, rejection finality and duplicate-decision prevention.
contract VeilApprovalManager {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");
    bytes32 public constant ROLE_APPROVER = keccak256("VEIL_APPROVER");

    enum Status {
        None,
        Pending,
        Approved,
        Rejected,
        Expired
    }

    struct Request {
        bytes32 orgId;
        bytes32 module;
        bytes32 opId;
        bytes32 payloadHash;
        uint8 requiredCount;
        uint8 approvalCount;
        uint64 createdAt;
        uint64 expiresAt;
        Status status;
    }

    VeilOrganizationRegistry public immutable registry;
    mapping(uint256 => Request) private _requests;
    mapping(uint256 => mapping(address => bool)) public hasDecided;
    mapping(bytes32 => uint256) public activeRequest;
    mapping(address => bool) public modules;

    uint256 public requestCount;
    address public governor;

    event RequestCreated(
        uint256 indexed requestId,
        bytes32 indexed orgId,
        bytes32 indexed module,
        bytes32 opId,
        bytes32 payloadHash,
        uint8 requiredCount,
        uint64 expiresAt
    );
    event DecisionRecorded(uint256 indexed requestId, address indexed approver, bool approve);
    event RequestFinalized(uint256 indexed requestId, bool approved);
    event RequestExpired(uint256 indexed requestId);
    event ModuleUpdated(address indexed module, bool allowed);

    error NotAuthorized();
    error InvalidInput();
    error InvalidState();
    error RequestExpiredError();
    error AlreadyDecided();
    error DuplicateRequest();
    error RequestNotFound();

    modifier onlyGovernor() {
        if (msg.sender != governor) revert NotAuthorized();
        _;
    }

    constructor(address registry_) {
        registry = VeilOrganizationRegistry(registry_);
        governor = msg.sender;
    }

    function setModule(address module, bool allowed) external onlyGovernor {
        if (module == address(0)) revert InvalidInput();
        modules[module] = allowed;
        emit ModuleUpdated(module, allowed);
    }

    function createRequest(
        bytes32 orgId,
        bytes32 module,
        bytes32 opId,
        bytes32 payloadHash,
        uint8 requiredCount,
        uint64 ttlSeconds
    ) external returns (uint256 requestId) {
        if (!modules[msg.sender] && !registry.hasRole(orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        if (requiredCount == 0 || requiredCount > 10) revert InvalidInput();
        if (ttlSeconds < 3600 || ttlSeconds > 30 days) revert InvalidInput();
        if (opId == bytes32(0) || payloadHash == bytes32(0)) revert InvalidInput();
        bytes32 key = keccak256(abi.encode(orgId, module, opId));
        if (activeRequest[key] != 0) revert DuplicateRequest();

        requestId = ++requestCount;
        uint64 expiresAt = uint64(block.timestamp) + ttlSeconds;
        _requests[requestId] = Request({
            orgId: orgId,
            module: module,
            opId: opId,
            payloadHash: payloadHash,
            requiredCount: requiredCount,
            approvalCount: 0,
            createdAt: uint64(block.timestamp),
            expiresAt: expiresAt,
            status: Status.Pending
        });
        activeRequest[key] = requestId;
        emit RequestCreated(requestId, orgId, module, opId, payloadHash, requiredCount, expiresAt);
    }

    function decide(uint256 requestId, bool approve) external {
        Request storage r = _requests[requestId];
        if (r.status == Status.None) revert RequestNotFound();
        if (r.status != Status.Pending) revert InvalidState();
        if (block.timestamp > r.expiresAt) revert RequestExpiredError();
        if (!registry.hasRole(r.orgId, ROLE_APPROVER, msg.sender)) revert NotAuthorized();
        if (hasDecided[requestId][msg.sender]) revert AlreadyDecided();

        hasDecided[requestId][msg.sender] = true;
        emit DecisionRecorded(requestId, msg.sender, approve);

        if (!approve) {
            r.status = Status.Rejected;
            _clearActive(r);
            emit RequestFinalized(requestId, false);
            return;
        }

        r.approvalCount += 1;
        if (r.approvalCount >= r.requiredCount) {
            r.status = Status.Approved;
            _clearActive(r);
            emit RequestFinalized(requestId, true);
        }
    }

    function expire(uint256 requestId) external {
        Request storage r = _requests[requestId];
        if (r.status == Status.None) revert RequestNotFound();
        if (r.status != Status.Pending && r.status != Status.Approved) revert InvalidState();
        if (block.timestamp <= r.expiresAt) revert InvalidState();
        r.status = Status.Expired;
        _clearActive(r);
        emit RequestExpired(requestId);
    }

    function isApproved(uint256 requestId) external view returns (bool) {
        Request storage r = _requests[requestId];
        return r.status == Status.Approved && block.timestamp <= r.expiresAt;
    }

    function getRequest(uint256 requestId)
        external
        view
        returns (
            bytes32 orgId,
            bytes32 module,
            bytes32 opId,
            bytes32 payloadHash,
            uint8 requiredCount,
            uint8 approvalCount,
            uint64 createdAt,
            uint64 expiresAt,
            Status status
        )
    {
        Request storage r = _requests[requestId];
        return (
            r.orgId,
            r.module,
            r.opId,
            r.payloadHash,
            r.requiredCount,
            r.approvalCount,
            r.createdAt,
            r.expiresAt,
            r.status
        );
    }

    function _clearActive(Request storage r) internal {
        bytes32 key = keccak256(abi.encode(r.orgId, r.module, r.opId));
        if (activeRequest[key] == 0) return;
        activeRequest[key] = 0;
    }
}
