// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, ebool, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaMultiChainConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { VeilOrganizationRegistry } from "./VeilOrganizationRegistry.sol";
import { VeilAuditRegistry } from "./VeilAuditRegistry.sol";

/// @title VeilProcurementManager
/// @notice Sealed-bid procurement: encrypted bids, homomorphic arg-min evaluation, winner disclosure without leaking losing bids.
contract VeilProcurementManager is ZamaMultiChainConfig {
    bytes32 public constant ROLE_CONTROLLER = keccak256("VEIL_CONTROLLER");
    bytes32 public constant EVIDENCE_AMOUNT_DISCLOSED = keccak256("winning_amount_disclosed");

    enum RfqState {
        None,
        Open,
        Evaluating,
        Awarded,
        Disclosed
    }

    struct Rfq {
        bytes32 orgId;
        address issuer;
        bytes32 titleHash;
        uint32 bidCount;
        RfqState state;
        uint64 closesAt;
        uint64 disclosureWindow;
        uint64 disclosureDeadline;
        address[] bidders;
        mapping(address => bool) hasBid;
        mapping(uint256 => euint64) bids;
        euint64 best;
        euint64 bestIdx;
        uint256 winnerIdx;
        address winner;
        bool winnerFinalized;
        bool amountRequested;
        uint64 winningAmount;
    }

    VeilOrganizationRegistry public immutable registry;
    VeilAuditRegistry public immutable auditRegistry;

    mapping(uint256 => Rfq) private _rfqs;
    uint256 public rfqCount;

    event RfqCreated(uint256 indexed rfqId, bytes32 indexed orgId, address indexed issuer, uint64 closesAt, uint64 disclosureWindow);
    event BidCommitted(uint256 indexed rfqId, uint256 indexed idx, address indexed bidder, bytes32 bidHandle);
    event EvaluationCompleted(uint256 indexed rfqId, bytes32 bestIdxHandle);
    event Awarded(uint256 indexed rfqId, uint256 indexed winnerIdx, address indexed winner);
    event AmountDisclosureRequested(uint256 indexed rfqId, bytes32 bestHandle);
    event WinningAmountDisclosed(uint256 indexed rfqId, uint64 amount);

    error NotAuthorized();
    error InvalidInput();
    error InvalidState();
    error OrgInactive();
    error RfqNotFound();
    error BidWindowClosed();
    error BidWindowOpen();
    error AlreadyBid();
    error NoBids();
    error NoBidFound();
    error DisclosureWindowClosed();
    error AclSenderNotAllowed();

    constructor(address registry_, address auditRegistry_) {
        registry = VeilOrganizationRegistry(registry_);
        auditRegistry = VeilAuditRegistry(auditRegistry_);
    }

    function _requireController(bytes32 orgId) internal view {
        if (!registry.hasRole(orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        if (!registry.isActive(orgId)) revert OrgInactive();
    }

    function createRfq(bytes32 orgId, bytes32 titleHash, uint64 closesAt, uint64 disclosureWindowSeconds)
        external
        returns (uint256 rfqId)
    {
        _requireController(orgId);
        if (closesAt <= block.timestamp) revert InvalidInput();
        if (disclosureWindowSeconds < 1 hours || disclosureWindowSeconds > 30 days) revert InvalidInput();

        rfqId = ++rfqCount;
        Rfq storage r = _rfqs[rfqId];
        r.orgId = orgId;
        r.issuer = msg.sender;
        r.titleHash = titleHash;
        r.state = RfqState.Open;
        r.closesAt = closesAt;
        r.disclosureWindow = disclosureWindowSeconds;
        emit RfqCreated(rfqId, orgId, msg.sender, closesAt, disclosureWindowSeconds);
    }

    function commitBid(uint256 rfqId, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        Rfq storage r = _rfqs[rfqId];
        if (r.state == RfqState.None) revert RfqNotFound();
        if (r.state != RfqState.Open) revert InvalidState();
        if (block.timestamp >= r.closesAt) revert BidWindowClosed();
        if (r.hasBid[msg.sender]) revert AlreadyBid();

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowThis(amount);
        uint256 idx = r.bidCount;
        r.bids[idx] = amount;
        r.hasBid[msg.sender] = true;
        r.bidders.push(msg.sender);
        r.bidCount = uint32(idx + 1);
        emit BidCommitted(rfqId, idx, msg.sender, FHE.toBytes32(amount));
    }

    function evaluateLowestBid(uint256 rfqId) external {
        Rfq storage r = _rfqs[rfqId];
        if (r.state == RfqState.None) revert RfqNotFound();
        if (r.state != RfqState.Open) revert InvalidState();
        if (block.timestamp < r.closesAt) revert BidWindowOpen();
        if (r.bidCount == 0) revert NoBids();
        if (msg.sender != r.issuer && !registry.hasRole(r.orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();

        r.state = RfqState.Evaluating;
        euint64 best = r.bids[0];
        euint64 bestIdx = FHE.asEuint64(0);
        for (uint256 i = 1; i < r.bidCount; ++i) {
            ebool less = FHE.lt(r.bids[i], best);
            best = FHE.select(less, r.bids[i], best);
            bestIdx = FHE.select(less, FHE.asEuint64(uint64(i)), bestIdx);
        }
        r.best = best;
        r.bestIdx = bestIdx;
        FHE.allowThis(best);
        FHE.allowThis(bestIdx);
        // Only the winning index is made publicly decryptable; the winning amount stays encrypted.
        FHE.makePubliclyDecryptable(bestIdx);
        emit EvaluationCompleted(rfqId, FHE.toBytes32(bestIdx));
    }

    function finalizeWinner(uint256 rfqId, bytes calldata abiEncodedClearTexts, bytes calldata proof) external {
        Rfq storage r = _rfqs[rfqId];
        if (r.state != RfqState.Evaluating) revert InvalidState();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(r.bestIdx);
        FHE.checkSignatures(handles, abiEncodedClearTexts, proof);
        (uint64 winnerIdx) = abi.decode(abiEncodedClearTexts, (uint64));
        if (winnerIdx >= r.bidCount) revert InvalidInput();

        r.winnerIdx = uint256(winnerIdx);
        r.winner = r.bidders[winnerIdx];
        r.winnerFinalized = true;
        r.state = RfqState.Awarded;
        r.disclosureDeadline = uint64(block.timestamp) + r.disclosureWindow;
        emit Awarded(rfqId, uint256(winnerIdx), r.winner);
    }

    function requestAmountDisclosure(uint256 rfqId) external {
        Rfq storage r = _rfqs[rfqId];
        if (r.state != RfqState.Awarded) revert InvalidState();
        if (msg.sender != r.issuer && !registry.hasRole(r.orgId, ROLE_CONTROLLER, msg.sender)) revert NotAuthorized();
        if (block.timestamp > r.disclosureDeadline) revert DisclosureWindowClosed();
        r.amountRequested = true;
        FHE.makePubliclyDecryptable(r.best);
        emit AmountDisclosureRequested(rfqId, FHE.toBytes32(r.best));
    }

    function discloseWinningAmount(uint256 rfqId, bytes calldata abiEncodedClearTexts, bytes calldata proof)
        external
    {
        Rfq storage r = _rfqs[rfqId];
        if (r.state != RfqState.Awarded || !r.amountRequested) revert InvalidState();
        if (block.timestamp > r.disclosureDeadline) revert DisclosureWindowClosed();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(r.best);
        FHE.checkSignatures(handles, abiEncodedClearTexts, proof);
        (uint64 amount) = abi.decode(abiEncodedClearTexts, (uint64));

        r.winningAmount = amount;
        r.state = RfqState.Disclosed;
        auditRegistry.recordEvidence(
            r.orgId,
            keccak256("procurement"),
            bytes32(rfqId),
            EVIDENCE_AMOUNT_DISCLOSED,
            bytes32(0),
            keccak256(abi.encode(rfqId, r.winnerIdx, amount)),
            FHE.toBytes32(r.best)
        );
        emit WinningAmountDisclosed(rfqId, amount);
    }

    function getRfq(uint256 rfqId)
        external
        view
        returns (
            bytes32 orgId,
            address issuer,
            bytes32 titleHash,
            uint32 bidCount,
            RfqState state,
            uint64 closesAt,
            uint64 disclosureDeadline,
            bool winnerFinalized,
            uint256 winnerIdx,
            address winner,
            bool amountRequested,
            uint64 winningAmount
        )
    {
        Rfq storage r = _rfqs[rfqId];
        if (r.state == RfqState.None) revert RfqNotFound();
        return (
            r.orgId,
            r.issuer,
            r.titleHash,
            r.bidCount,
            r.state,
            r.closesAt,
            r.disclosureDeadline,
            r.winnerFinalized,
            r.winnerIdx,
            r.winner,
            r.amountRequested,
            r.winningAmount
        );
    }

    function getBid(uint256 rfqId, uint256 index) external view returns (address bidder, bytes32 bidHandle) {
        Rfq storage r = _rfqs[rfqId];
        if (r.state == RfqState.None || index >= r.bidCount) revert NoBidFound();
        return (r.bidders[index], FHE.toBytes32(r.bids[index]));
    }

    function bestIdxHandleOf(uint256 rfqId) external view returns (bytes32) {
        Rfq storage r = _rfqs[rfqId];
        if (r.state == RfqState.None || r.bidCount == 0) return bytes32(0);
        return FHE.toBytes32(r.bestIdx);
    }

    function bestHandleOf(uint256 rfqId) external view returns (bytes32) {
        Rfq storage r = _rfqs[rfqId];
        if (r.state == RfqState.None || r.bidCount == 0) return bytes32(0);
        return FHE.toBytes32(r.best);
    }
}
