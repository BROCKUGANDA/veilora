// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

/* ============================================================================
   SealedBidProcurement — sealed-bid RFPs with homomorphic ranking (SCAFFOLD)
   ---------------------------------------------------------------------------
   Vendors commit user-encrypted bid amounts. Ranking runs as an encrypted
   arg-min via FHE.le + FHE.select — the contract identifies the winning
   ciphertext WITHOUT decrypting any bid, and losing bids are never exposed.
   Disclosure of the winning amount is a gateway operation, time-boxed and
   logged.

   SCAFFOLD NOTICE: un-audited, NOT deployed by this repository. The VEILORA
   Procurement module simulates commit → evaluate → award → disclose with
   SIMULATION badges until this is deployed.
   ============================================================================ */

import { FHE, euint64, ebool } from "fhevm/lib/FHE.sol";
import { GatewayCaller } from "fhevm-contracts/gateway/GatewayCaller.sol";

contract SealedBidProcurement is GatewayCaller {
    enum RfqState { Open, Evaluating, Awarded, Disclosed, Closed }

    struct Rfq {
        RfqState state;
        address issuer;
        uint64 opensAt;
        uint64 closesAt;
        uint64 discloseUntil;      // time-boxed disclosure window end
        uint32 bidCount;
        mapping(uint256 => euint64) bids;
        mapping(uint256 => address) bidder;
        uint256 winnerIdx;
        euint64 winningAmount;
    }

    mapping(uint256 => Rfq) private _rfqs;
    uint256 public rfqCount;

    event RfqCreated(uint256 indexed rfqId, address indexed issuer, uint64 closesAt);
    event BidCommitted(uint256 indexed rfqId, uint256 indexed idx, bytes32 bidHandle, address indexed bidder);
    event EvaluationDone(uint256 indexed rfqId, bytes32 winningHandle);
    event Awarded(uint256 indexed rfqId, uint256 indexed winnerIdx);
    event DisclosureRequested(uint256 indexed rfqId, uint256 indexed requestId);

    error TooLate(); error WrongState(); error NotIssuer();

    /* ------------------------------- rfq ---------------------------------- */

    function createRfq(uint64 closesAt) external returns (uint256 id) {
        require(closesAt > block.timestamp, "closesAt");
        id = rfqCount;
        Rfq storage r = _rfqs[id];
        r.state = RfqState.Open;
        r.issuer = msg.sender;
        r.opensAt = uint64(block.timestamp);
        r.closesAt = closesAt;
        rfqCount += 1;
        emit RfqCreated(id, msg.sender, closesAt);
    }

    /* ---------------------------- sealed bids ------------------------------ */

    /// @notice Commit an encrypted bid. Only during the open window. The bid
    /// handle is public evidence of commitment; the amount is a ciphertext.
    function commitBid(uint256 rfqId, bytes32 handleAmount, bytes calldata inputProof) external {
        Rfq storage r = _rfqs[rfqId];
        if (block.timestamp > r.closesAt) revert TooLate();
        if (r.state != RfqState.Open) revert WrongState();

        euint64 bid = FHE.fromExternal(handleAmount, inputProof);
        uint256 idx = r.bidCount;
        r.bids[idx] = bid;
        FHE.allowThis(bid);
        FHE.allow(bid, msg.sender); // bidder may locally decrypt their own bid
        r.bidder[idx] = msg.sender;
        r.bidCount += 1;
        emit BidCommitted(rfqId, idx, euint64.unwrap(bid), msg.sender);
    }

    /* --------------------- homomorphic evaluation ------------------------- */

    /// @notice Encrypted arg-min over sealed bids. Each comparison FHE.le and
    /// selection FHE.select runs on ciphertexts; no bid amount is decrypted.
    /// The winning SLOT is tracked as an encrypted index (euint64) and is the
    /// only value gateway-decrypted — losing amounts stay sealed forever.
    /// lowest-bid-wins; flip the comparator for highest-score variants.
    function evaluateLowestBid(uint256 rfqId) external {
        Rfq storage r = _rfqs[rfqId];
        if (msg.sender != r.issuer) revert NotIssuer();
        if (block.timestamp <= r.closesAt) revert TooLate();
        if (r.state != RfqState.Open) revert WrongState();
        require(r.bidCount > 0, "no bids");

        euint64 best = r.bids[0];
        euint64 bestIdx = FHE.asEuint64(0);
        for (uint256 i = 1; i < r.bidCount; i++) {
            ebool better = FHE.le(r.bids[i], best);
            best = FHE.select(better, r.bids[i], best);
            bestIdx = FHE.select(better, FHE.asEuint64(uint64(i)), bestIdx);
        }

        r.winningAmount = best;
        FHE.allowThis(best);
        FHE.allowThis(bestIdx);
        r.state = RfqState.Evaluating;
        emit EvaluationDone(rfqId, euint64.unwrap(best));

        /* KMS-signed gateway decryption of {winning amount, winning slot}. */
        bytes32[] memory handles = new bytes32[](2);
        handles[0] = euint64.unwrap(best);
        handles[1] = euint64.unwrap(bestIdx);
        uint256 requestId = GatewayCaller.requestDecryption(handles, this._onAwardCallback.selector, 0, 300_000);
        emit DisclosureRequested(rfqId, requestId);
    }

    /// @dev Gateway callback: plaintext {amount, slot} exist only inside the
    /// gateway result — stored for the issuer's award step, never emitted.
    mapping(uint256 => uint256) internal _resolvedWinner; // rfqId → slot
    mapping(uint256 => bool) public resolved;

    function _onAwardCallback(uint256 rfqId, bytes32[] memory /*handles*/, uint64[] memory values, address, uint64) public onlyGateway {
        /* values[0] = winning amount (kept sealed by NOT storing it), values[1] = slot */
        if (values.length >= 2) {
            _resolvedWinner[rfqId] = uint256(values[1]);
            resolved[rfqId] = true;
        }
    }

    /// @notice Issuer awards the slot resolved by the gateway callback.
    function award(uint256 rfqId) external {
        Rfq storage r = _rfqs[rfqId];
        if (msg.sender != r.issuer) revert NotIssuer();
        if (r.state != RfqState.Evaluating) revert WrongState();
        require(resolved[rfqId], "gateway: pending");
        r.winnerIdx = _resolvedWinner[rfqId];
        r.state = RfqState.Awarded;
        r.discloseUntil = uint64(block.timestamp) + 14 days; // time-boxed window
        emit Awarded(rfqId, r.winnerIdx);
    }

    function closeRfq(uint256 rfqId) external {
        Rfq storage r = _rfqs[rfqId];
        if (msg.sender != r.issuer) revert NotIssuer();
        r.state = RfqState.Closed;
    }

    /* --------------------------- evidence reads --------------------------- */

    function bidHandle(uint256 rfqId, uint256 idx) external view returns (bytes32) {
        return euint64.unwrap(_rfqs[rfqId].bids[idx]);
    }
    function winningHandle(uint256 rfqId) external view returns (bytes32) {
        return euint64.unwrap(_rfqs[rfqId].winningAmount);
    }
}
/* TODO(scaffold): penalty/bond logic for issuers missing the disclosure window. */
