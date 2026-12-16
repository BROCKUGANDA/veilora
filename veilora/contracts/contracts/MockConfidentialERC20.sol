// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

/* ============================================================================
   MockConfidentialERC20 — minimal confidential token stand-in (SCAFFOLD)
   ---------------------------------------------------------------------------
   Purpose: local/testnet stand-in for a Zama-standard ConfidentialERC20 so the
   VEILORA treasury / payroll contracts can be exercised end-to-end.
   Balances are euint64 ciphertexts. Plain amounts never exist on-chain.

   SCAFFOLD NOTICE: not audited, not deployed by this repository. On a real
   deployment, prefer Zama's audited ConfidentialERC20 base contracts.
   ============================================================================ */

import { FHE, euint64, ebool } from "fhevm/lib/FHE.sol";

contract MockConfidentialERC20 {
    string public name = "Veilora Mock Confidential USD";
    string public symbol = "mcUSD";
    uint8 public decimals = 2;

    address public immutable governor;

    /* encrypted balances — the ONLY balance representation in this token */
    mapping(address => euint64) private _balances;

    /* settlement modules allowed to move sealed funds (vault, payroll) */
    mapping(address => bool) public modules;

    event Transfer(address indexed from, address indexed to);
    event ModuleUpdated(address indexed module, bool enabled);

    constructor(address governor_) {
        governor = governor_;
        euint64 zero = FHE.asEuint64(0);
        FHE.allowThis(zero);
    }

    function setModule(address m, bool enabled) external {
        require(msg.sender == governor, "auth: governor");
        modules[m] = enabled;
        emit ModuleUpdated(m, enabled);
    }

    function _encBalance(address a) internal view returns (euint64) {
        if (!FHE.isInitialized(_balances[a])) return FHE.asEuint64(0);
        return _balances[a];
    }

    /// @notice Mint to the treasury only (settlement source of funds).
    function treasuryMint(address treasury, bytes32 handleAmount, bytes calldata inputProof) external {
        require(msg.sender == governor, "auth: governor");
        euint64 amount = FHE.fromExternal(handleAmount, inputProof);
        _balances[treasury] = FHE.add(_encBalance(treasury), amount);
        FHE.allowThis(_balances[treasury]);
        FHE.allow(_balances[treasury], treasury);
        emit Transfer(address(0), treasury);
    }

    /// @notice Encrypted transfer by the holder (clamped — an over-spend
    /// silently moves zero instead of reverting, so encrypted state can
    /// never underflow).
    function transfer(address to, bytes32 handleAmount, bytes calldata inputProof) external {
        euint64 amount = FHE.fromExternal(handleAmount, inputProof);
        _move(msg.sender, to, amount);
        FHE.allow(_balances[msg.sender], msg.sender);
        FHE.allow(_balances[to], to);
    }

    /// @notice Settlement-module entry point (vault withdrawals, payroll
    /// payouts). Amount crosses as an euint64 ciphertext — still sealed.
    function confidentialTransferFrom(address from, address to, euint64 amount) external {
        require(modules[msg.sender], "auth: module");
        _move(from, to, amount);
        FHE.allow(_balances[from], from);
        FHE.allow(_balances[to], to);
    }

    function _move(address from, address to, euint64 amount) internal {
        ebool fits = FHE.le(amount, _encBalance(from));
        euint64 moved = FHE.select(fits, amount, FHE.asEuint64(0));
        _balances[from] = FHE.sub(_encBalance(from), moved);
        _balances[to] = FHE.add(_encBalance(to), moved);
        FHE.allowThis(_balances[from]);
        FHE.allowThis(_balances[to]);
        emit Transfer(from, to); // commitment event — amounts stay sealed
    }

    /// @notice Auditor disclosure: expose the holder's balance HANDLE; any
    /// decryption happens through the gateway with KMS signatures, never here.
    function balanceHandleOf(address a) external view returns (bytes32) {
        return euint64.unwrap(_encBalance(a));
    }
}
