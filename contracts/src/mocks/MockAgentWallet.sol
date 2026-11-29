// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Local stand-in for an Altana smart agentic wallet. Mirrors the guarantees Talentify relies on:
///         an owner (admin) grants one session key a per-period spend cap on a token, an allowlist of
///         contracts it may call, and an expiry; the owner revokes it in one transaction. A session batch
///         executes atomically. Never deploy to mainnet — use Altana there.
contract MockAgentWallet {
    struct Call {
        address to;
        uint256 value;
        bytes data;
    }

    struct Session {
        address key;
        uint64 expiry;
        address capToken;
        uint128 cap;
        uint64 period;
        uint64 periodStart;
        uint128 spent;
        bool revoked;
    }

    address public immutable owner;
    Session public session;
    mapping(address => bool) public allowed;
    address[] internal _allowlist;

    event SessionGranted(address indexed key, address capToken, uint128 cap, uint64 period, uint64 expiry);
    event SessionRevoked(address indexed key);
    event Executed(address indexed by, uint256 calls);

    error NotOwner();
    error NotSession();
    error SessionInactive();
    error TargetNotAllowed(address target);
    error CapExceeded(uint256 remaining, uint256 requested);
    error CallFailed(uint256 index, bytes reason);

    constructor(address owner_) {
        owner = owner_;
    }

    receive() external payable {}

    function grantSession(
        address key,
        uint64 expiry,
        address[] calldata targets,
        address capToken,
        uint128 cap,
        uint64 period
    ) external {
        if (msg.sender != owner) revert NotOwner();
        for (uint256 i; i < _allowlist.length; i++) allowed[_allowlist[i]] = false;
        delete _allowlist;
        for (uint256 i; i < targets.length; i++) {
            allowed[targets[i]] = true;
            _allowlist.push(targets[i]);
        }
        session = Session(key, expiry, capToken, cap, period, uint64(block.timestamp), 0, false);
        emit SessionGranted(key, capToken, cap, period, expiry);
    }

    function revokeSession() external {
        if (msg.sender != owner) revert NotOwner();
        session.revoked = true;
        emit SessionRevoked(session.key);
    }

    function allowlist() external view returns (address[] memory) {
        return _allowlist;
    }

    /// @notice Whether the session is live, the cap left this period, and when it next resets.
    function sessionStatus() public view returns (bool active, uint256 remaining, uint64 resetsAt) {
        Session memory s = session;
        active = s.key != address(0) && !s.revoked && s.expiry > block.timestamp;
        uint128 spent = s.spent;
        if (s.period != 0) {
            uint64 elapsed = (uint64(block.timestamp) - s.periodStart) / s.period;
            if (elapsed > 0) spent = 0;
            resetsAt = s.periodStart + (elapsed + 1) * s.period;
        }
        remaining = active && s.cap > spent ? s.cap - spent : 0;
    }

    /// @notice Session-key batch. All calls succeed or the whole batch reverts.
    function execute(Call[] calldata calls) external {
        Session storage s = session;
        if (msg.sender != s.key) revert NotSession();
        if (s.revoked || s.expiry <= block.timestamp) revert SessionInactive();
        if (s.period != 0) {
            uint64 elapsed = (uint64(block.timestamp) - s.periodStart) / s.period;
            if (elapsed > 0) {
                s.periodStart += elapsed * s.period;
                s.spent = 0;
            }
        }
        for (uint256 i; i < calls.length; i++) {
            Call calldata c = calls[i];
            if (!allowed[c.to]) revert TargetNotAllowed(c.to);
            if (c.to == s.capToken) _charge(s, c.data);
            (bool ok, bytes memory ret) = c.to.call{value: c.value}(c.data);
            if (!ok) revert CallFailed(i, ret);
        }
        emit Executed(msg.sender, calls.length);
    }

    /// @notice Owner batch (funding, approvals, admin). Not capped.
    function executeAsOwner(Call[] calldata calls) external {
        if (msg.sender != owner) revert NotOwner();
        for (uint256 i; i < calls.length; i++) {
            (bool ok, bytes memory ret) = calls[i].to.call{value: calls[i].value}(calls[i].data);
            if (!ok) revert CallFailed(i, ret);
        }
    }

    /// @dev Counts ERC-20 approve/transfer amounts on the capped token against the session cap.
    function _charge(Session storage s, bytes calldata data) internal {
        if (data.length < 68) return;
        bytes4 sel = bytes4(data[:4]);
        if (sel != 0x095ea7b3 && sel != 0xa9059cbb) return; // approve, transfer
        uint256 amount = abi.decode(data[36:68], (uint256));
        uint256 remaining = s.cap > s.spent ? s.cap - s.spent : 0;
        if (amount > remaining) revert CapExceeded(remaining, amount);
        s.spent += uint128(amount);
    }
}

/// @notice One agent wallet per owner, at a predictable address.
contract MockAgentWalletFactory {
    mapping(address => address) public walletOf;

    event WalletCreated(address indexed owner, address wallet);

    function create() external returns (address wallet) {
        wallet = walletOf[msg.sender];
        if (wallet != address(0)) return wallet;
        wallet = address(new MockAgentWallet{salt: bytes32(uint256(uint160(msg.sender)))}(msg.sender));
        walletOf[msg.sender] = wallet;
        emit WalletCreated(msg.sender, wallet);
    }
}
