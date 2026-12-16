// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaMultiChainConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title VeilConfidentialToken
/// @notice Test/demo confidential settlement asset (vcUSD, 2 decimals). NOT ERC-20 / ERC-7984.
/// @dev Balances are euint64 ciphertexts; transfers clamp to zero on insufficient encrypted balance and never reveal amounts.
contract VeilConfidentialToken is ZamaMultiChainConfig {
    string public constant name = "VEILORA Confidential USD";
    string public constant symbol = "vcUSD";
    uint8 public constant decimals = 2;

    address public governor;
    mapping(address => bool) public modules;
    mapping(address => euint64) private _balances;

    event ModuleUpdated(address indexed module, bool allowed);
    event ConfidentialMinted(address indexed to, bytes32 balanceHandle);
    event ConfidentialTransfer(address indexed from, address indexed to);
    event ConfidentialTransferFrom(address indexed spender, address indexed from, address indexed to);

    error NotAuthorized();
    error InvalidInput();
    error AclSenderNotAllowed();

    modifier onlyGovernor() {
        if (msg.sender != governor) revert NotAuthorized();
        _;
    }

    modifier onlyModule() {
        if (!modules[msg.sender]) revert NotAuthorized();
        _;
    }

    constructor() {
        governor = msg.sender;
    }

    function setModule(address module, bool allowed) external onlyGovernor {
        if (module == address(0)) revert InvalidInput();
        modules[module] = allowed;
        emit ModuleUpdated(module, allowed);
    }

    function _bal(address account) internal returns (euint64) {
        if (!FHE.isInitialized(_balances[account])) return FHE.asEuint64(0);
        return _balances[account];
    }

    function _setBalance(address account, euint64 value) internal {
        _balances[account] = value;
        FHE.allowThis(value);
        FHE.allow(value, account);
    }

    function _move(address from, address to, euint64 amount) internal returns (euint64 moved) {
        euint64 fromBal = _bal(from);
        euint64 toBal = _bal(to);
        euint64 zero = FHE.asEuint64(0);
        moved = FHE.select(FHE.le(amount, fromBal), amount, zero);
        euint64 newFrom = FHE.sub(fromBal, moved);
        euint64 newTo = FHE.add(toBal, moved);
        _setBalance(from, newFrom);
        _setBalance(to, newTo);
    }

    function mint(address to, externalEuint64 encryptedAmount, bytes calldata inputProof) external onlyGovernor {
        if (to == address(0)) revert InvalidInput();
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        euint64 newBal = FHE.add(_bal(to), amount);
        _setBalance(to, newBal);
        emit ConfidentialMinted(to, FHE.toBytes32(newBal));
    }

    function confidentialTransfer(address to, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        if (to == address(0) || to == msg.sender) revert InvalidInput();
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        _move(msg.sender, to, amount);
        emit ConfidentialTransfer(msg.sender, to);
    }

    /// @notice Module-driven transfer (treasury / settlement modules). Caller must grant transient ACL on `amount`.
    function confidentialTransferFrom(address from, address to, euint64 amount)
        external
        onlyModule
        returns (euint64 moved)
    {
        if (from == address(0) || to == address(0) || from == to) revert InvalidInput();
        if (!FHE.isSenderAllowed(amount)) revert AclSenderNotAllowed();
        moved = _move(from, to, amount);
        FHE.allowTransient(moved, msg.sender);
        emit ConfidentialTransferFrom(msg.sender, from, to);
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    function isBalanceInitialized(address account) external view returns (bool) {
        return FHE.isInitialized(_balances[account]);
    }
}
