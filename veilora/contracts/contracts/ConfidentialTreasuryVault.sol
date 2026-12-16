// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

/* ============================================================================
   ConfidentialTreasuryVault — per-asset confidential treasury (SCAFFOLD)
   ---------------------------------------------------------------------------
   One vault per (org, confidential token). Encrypted record of holdings,
   encrypted budget ceilings, homomorphic policy verdicts and gateway-based,
   time-boxed disclosure for auditors.

   SCAFFOLD NOTICE: architecture-complete, un-audited, NOT deployed by this
   repository. The VEILORA web app simulates this state machine with clear
   SIMULATION badges until this contract is deployed for real.
   ============================================================================ */

import { FHE, euint64, ebool } from "fhevm/lib/FHE.sol";
import { GatewayCaller } from "fhevm-contracts/gateway/GatewayCaller.sol";

interface IConfidentialToken {
    function confidentialTransferFrom(address from, address to, euint64 amount) external;
    function balanceHandleOf(address a) external view returns (bytes32);
}

contract ConfidentialTreasuryVault is GatewayCaller {
    IConfidentialToken public immutable token;

    /* roles: plaintext config, not financial data */
    address public governor;
    mapping(address => bool) public operators;
    mapping(address => bool) public auditors;

    /* encrypted treasury record — the only holding representation */
    euint64 private _record;

    /* encrypted budget ceiling + remaining */
    euint64 private _budget;
    bool public budgetSet;

    /* disclosure lifecycle (gateway request ids) */
    struct DisclosureRequest { address auditor; uint64 requestedAt; bool fulfilled; }
    mapping(uint256 => DisclosureRequest) public disclosures;
    uint256 public disclosureCount;

    event DepositCommitted(address indexed operator, bytes32 recordHandle);
    event WithdrawalCommitted(address indexed operator, address indexed to, bytes32 recordHandle);
    event BudgetCommitted(bytes32 budgetHandle);
    event PolicyVerdict(bytes32 verdictHandle);            // ebool handle, not a bool
    event DisclosureRequested(uint256 indexed requestId, address indexed auditor);
    event DisclosureFulfilled(uint256 indexed requestId);
    event OperatorUpdated(address indexed op, bool enabled);

    modifier onlyGovernor() { require(msg.sender == governor, "auth: governor"); _; }
    modifier onlyOperator() { require(operators[msg.sender] || msg.sender == governor, "auth: operator"); _; }

    constructor(address token_) GatewayCaller() {
        token = IConfidentialToken(token_);
        governor = msg.sender;
        euint64 zero = FHE.asEuint64(0);
        _record = zero;
        FHE.allowThis(_record);
    }

    /* ------------------------------ treasury ------------------------------ */

    /// @notice Confidential deposit: user encrypts the amount client-side
    /// (fhevm SDK), the coprocessor verifies the input proof.
    function deposit(bytes32 handleAmount, bytes calldata inputProof) external onlyOperator {
        euint64 amount = FHE.fromExternal(handleAmount, inputProof);
        _record = FHE.add(_record, amount);
        FHE.allowThis(_record);
        FHE.allow(_record, governor);
        emit DepositCommitted(msg.sender, euint64.unwrap(_record));
    }

    /// @notice Confidential withdrawal: clamped transfer (over-spend moves 0).
    function withdraw(address to, bytes32 handleAmount, bytes calldata inputProof) external onlyOperator {
        euint64 amount = FHE.fromExternal(handleAmount, inputProof);
        ebool fits = FHE.le(amount, _record);
        euint64 moved = FHE.select(fits, amount, FHE.asEuint64(0));

        _record = FHE.sub(_record, moved);
        FHE.allowThis(_record);
        FHE.allow(_record, governor);
        token.confidentialTransferFrom(address(this), to, moved);
        emit WithdrawalCommitted(msg.sender, to, euint64.unwrap(_record));
    }

    /* ------------------------- encrypted budgeting ------------------------ */

    /// @notice Set the budget ceiling as an encrypted value (never plaintext).
    function setBudgetEncrypted(bytes32 handleBudget, bytes calldata inputProof) external onlyGovernor {
        _budget = FHE.fromExternal(handleBudget, inputProof);
        FHE.allowThis(_budget);
        budgetSet = true;
        emit BudgetCommitted(euint64.unwrap(_budget));
    }

    /// @notice Homomorphic policy verdict: FHE.le(record, budget) — evaluated
    /// on ciphertexts, verdict itself stays encrypted; each authorized caller
    /// gets a local-decrypt permit for the verdict only.
    function checkBudgetHeadroom() external onlyOperator returns (ebool verdict) {
        require(budgetSet, "budget: unset");
        verdict = FHE.le(_record, _budget);
        FHE.allowThis(verdict);
        FHE.allow(verdict, msg.sender);
        emit PolicyVerdict(euint64.unwrap(verdict));
    }

    /* ---------------------- gateway-based disclosure ---------------------- */

    /// @notice Auditor requests disclosure of the treasury record. The gateway
    /// decrypts to the auditor's public key after KMS signature threshold —
    /// this contract never sees plaintext, and the grant is logged on-chain.
    function requestTreasuryDisclosure() external onlyGovernor returns (uint256 requestId) {
        require(auditors[msg.sender] || msg.sender == governor, "auth: auditor");
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint64.unwrap(_record);
        requestId = GatewayCaller.requestDecryption(handles, this._onDiscloseCallback.selector, 0, 300_000);
        disclosures[requestId] = DisclosureRequest({ auditor: msg.sender, requestedAt: uint64(block.timestamp), fulfilled: false });
        disclosureCount += 1;
        emit DisclosureRequested(requestId, msg.sender);
    }

    /// @dev Gateway callback — KMS-signed plaintext reaches the REQUESTER's
    /// off-chain endpoint through the gateway, not through this contract.
    function _onDiscloseCallback(uint256 requestId, bytes32, address, uint64) public onlyGateway {
        disclosures[requestId].fulfilled = true;
        emit DisclosureFulfilled(requestId);
    }

    /* ------------------------------- admin -------------------------------- */

    function setOperator(address op, bool enabled) external onlyGovernor {
        operators[op] = enabled;
        emit OperatorUpdated(op, enabled);
    }

    function setAuditor(address a, bool enabled) external onlyGovernor {
        auditors[a] = enabled;
    }

    /// @notice Read-only handle for off-chain evidence packs (no decryption).
    function recordHandle() external view returns (bytes32) { return euint64.unwrap(_record); }
    function budgetHandle() external view returns (bytes32) {
        return budgetSet ? euint64.unwrap(_budget) : bytes32(0);
    }
}
