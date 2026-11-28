// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "./interfaces/IERC20.sol";
import {IFxAdapter} from "./interfaces/IFxAdapter.sol";
import {SafeTransfer} from "./lib/SafeTransfer.sol";

/// @title TalentifyRegistry
/// @notice Verified-talent payout rail on Celo. Contributors are registered only after a Self
///         identity check; clients record contributions that move pending -> approved -> paid;
///         an approved contribution settles atomically (USDT -> cNGN via an FX adapter -> contributor)
///         in a single call, or not at all.
/// @dev Guardrails enforced here, independently of any session-key wallet:
///      - one payout per contribution id (status machine, checked before any external call)
///      - only Active (verified) contributors can be paid
///      - recipient must receive exactly `amountCngn`; spend can never exceed caller's `maxUsdtIn`
///      - operators (agents) spend under a per-client cap with period reset, expiry and instant revoke
contract TalentifyRegistry {
    using SafeTransfer for IERC20;

    // ─────────────────────────────────────────────────────────────── types

    enum ContributorStatus {
        None,
        Active,
        Suspended
    }

    enum ContributionStatus {
        None,
        Pending,
        Approved,
        Paid,
        Rejected
    }

    struct Contributor {
        address payoutAddress;
        ContributorStatus status;
        uint64 verifiedAt;
        string selfAgentId;
        string githubHandle;
    }

    struct Contribution {
        bytes32 id;
        address client;
        bytes32 contributorKey;
        uint256 amountCngn;
        bytes32 descriptionHash;
        ContributionStatus status;
        address approver;
        uint64 createdAt;
        uint64 paidAt;
        uint256 usdtPaid;
    }

    struct OperatorGrant {
        uint128 cap; // max USDT (token units) per period; total cap when period == 0
        uint128 spent; // spent in the current period
        uint64 period; // seconds; 0 = never resets
        uint64 periodStart;
        uint64 expiry; // unix seconds; 0 = not granted / revoked
    }

    // ─────────────────────────────────────────────────────────────── errors

    error NotOwner();
    error NotVerifier();
    error NotAuthorized();
    error ZeroAddress();
    error EmptySelfId();
    error ContributorExists();
    error PayoutAddressInUse();
    error UnknownContributor();
    error ContributorNotActive();
    error ZeroAmount();
    error UnknownContribution();
    error BadStatus(ContributionStatus current);
    error OperatorInactive();
    error CapExceeded(uint256 remaining, uint256 requested);
    error Underdelivered(uint256 delivered, uint256 expected);

    // ─────────────────────────────────────────────────────────────── events

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event VerifierSet(address indexed verifier, bool allowed);
    event FxAdapterSet(address indexed adapter);
    event ContributorRegistered(
        bytes32 indexed key, string selfAgentId, address indexed payoutAddress, string githubHandle
    );
    event ContributorUpdated(bytes32 indexed key, address indexed payoutAddress, ContributorStatus status);
    event ApproverSet(address indexed client, address indexed approver, bool allowed);
    event AutoApproveThresholdSet(address indexed client, uint256 thresholdCngn);
    event OperatorGranted(
        address indexed client, address indexed operator, uint128 cap, uint64 period, uint64 expiry
    );
    event OperatorRevoked(address indexed client, address indexed operator);
    event ContributionCreated(
        bytes32 indexed id,
        address indexed client,
        bytes32 indexed contributorKey,
        uint256 amountCngn,
        bytes32 descriptionHash
    );
    event ContributionApproved(bytes32 indexed id, address indexed approver, bool autoApproved);
    event ContributionRejected(bytes32 indexed id, address indexed by);
    event PayoutExecuted(
        bytes32 indexed id,
        address indexed client,
        address indexed payoutAddress,
        bytes32 contributorKey,
        uint256 amountCngn,
        uint256 usdtSpent,
        address executor,
        bytes32 attributionTag
    );

    // ─────────────────────────────────────────────────────────────── state

    IERC20 public immutable usdt;
    IERC20 public immutable cngn;
    bytes32 public immutable attributionTag;

    address public owner;
    IFxAdapter public fxAdapter;

    mapping(address => bool) public isVerifier;
    mapping(bytes32 => Contributor) internal _contributors;
    mapping(address => bytes32) public contributorKeyOf; // payout address -> key
    bytes32[] internal _contributorKeys;

    mapping(bytes32 => Contribution) internal _contributions;
    bytes32[] internal _contributionIds;
    mapping(address => uint256) public clientNonce;

    mapping(address => mapping(address => bool)) public isApprover; // client => approver
    mapping(address => uint256) public autoApproveThreshold; // client => cNGN amount (0 = off)
    mapping(address => mapping(address => OperatorGrant)) internal _operators; // client => operator

    uint256 private _lock = 1;

    // ─────────────────────────────────────────────────────────────── modifiers

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyVerifier() {
        if (!isVerifier[msg.sender]) revert NotVerifier();
        _;
    }

    modifier nonReentrant() {
        require(_lock == 1, "reentrancy");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(IERC20 usdt_, IERC20 cngn_, IFxAdapter fxAdapter_, bytes32 attributionTag_) {
        if (address(usdt_) == address(0) || address(cngn_) == address(0)) revert ZeroAddress();
        usdt = usdt_;
        cngn = cngn_;
        fxAdapter = fxAdapter_;
        attributionTag = attributionTag_;
        owner = msg.sender;
        isVerifier[msg.sender] = true;
        emit OwnershipTransferred(address(0), msg.sender);
        emit VerifierSet(msg.sender, true);
        emit FxAdapterSet(address(fxAdapter_));
    }

    // ─────────────────────────────────────────────────────────────── admin

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function setVerifier(address verifier, bool allowed) external onlyOwner {
        isVerifier[verifier] = allowed;
        emit VerifierSet(verifier, allowed);
    }

    function setFxAdapter(IFxAdapter adapter) external onlyOwner {
        if (address(adapter) == address(0)) revert ZeroAddress();
        fxAdapter = adapter;
        emit FxAdapterSet(address(adapter));
    }

    // ─────────────────────────────────────────────────────────────── contributors

    function contributorKey(string calldata selfAgentId) public pure returns (bytes32) {
        return keccak256(bytes(selfAgentId));
    }

    /// @notice Called by a verifier (the Talentify agent) after it has validated the contributor's
    ///         Self identity proof off-chain. Only the resulting Self ID is stored — never passport data.
    function registerContributor(string calldata selfAgentId, address payoutAddress, string calldata githubHandle)
        external
        onlyVerifier
        returns (bytes32 key)
    {
        if (bytes(selfAgentId).length == 0) revert EmptySelfId();
        if (payoutAddress == address(0)) revert ZeroAddress();
        key = contributorKey(selfAgentId);
        if (_contributors[key].status != ContributorStatus.None) revert ContributorExists();
        if (contributorKeyOf[payoutAddress] != bytes32(0)) revert PayoutAddressInUse();

        _contributors[key] = Contributor({
            payoutAddress: payoutAddress,
            status: ContributorStatus.Active,
            verifiedAt: uint64(block.timestamp),
            selfAgentId: selfAgentId,
            githubHandle: githubHandle
        });
        contributorKeyOf[payoutAddress] = key;
        _contributorKeys.push(key);
        emit ContributorRegistered(key, selfAgentId, payoutAddress, githubHandle);
    }

    function updateContributor(bytes32 key, address payoutAddress, ContributorStatus status) external onlyVerifier {
        Contributor storage c = _contributors[key];
        if (c.status == ContributorStatus.None) revert UnknownContributor();
        if (status == ContributorStatus.None) revert BadStatus(ContributionStatus.None);
        if (payoutAddress == address(0)) revert ZeroAddress();
        if (payoutAddress != c.payoutAddress) {
            if (contributorKeyOf[payoutAddress] != bytes32(0)) revert PayoutAddressInUse();
            delete contributorKeyOf[c.payoutAddress];
            contributorKeyOf[payoutAddress] = key;
            c.payoutAddress = payoutAddress;
        }
        c.status = status;
        emit ContributorUpdated(key, payoutAddress, status);
    }

    function getContributor(bytes32 key) external view returns (Contributor memory) {
        return _contributors[key];
    }

    function contributorCount() external view returns (uint256) {
        return _contributorKeys.length;
    }

    function contributorKeyAt(uint256 i) external view returns (bytes32) {
        return _contributorKeys[i];
    }

    // ─────────────────────────────────────────────────────────────── client settings

    function setApprover(address approver, bool allowed) external {
        if (approver == address(0)) revert ZeroAddress();
        isApprover[msg.sender][approver] = allowed;
        emit ApproverSet(msg.sender, approver, allowed);
    }

    function setAutoApproveThreshold(uint256 thresholdCngn) external {
        autoApproveThreshold[msg.sender] = thresholdCngn;
        emit AutoApproveThresholdSet(msg.sender, thresholdCngn);
    }

    /// @notice Grant an agent the right to execute approved payouts from the caller's USDT,
    ///         bounded by `cap` per `period` (0 = lifetime cap) until `expiry`.
    ///         The caller must also `approve` this registry on the USDT token.
    function grantOperator(address operator, uint128 cap, uint64 period, uint64 expiry) external {
        if (operator == address(0)) revert ZeroAddress();
        if (expiry <= block.timestamp) revert OperatorInactive();
        _operators[msg.sender][operator] = OperatorGrant({
            cap: cap,
            spent: 0,
            period: period,
            periodStart: uint64(block.timestamp),
            expiry: expiry
        });
        emit OperatorGranted(msg.sender, operator, cap, period, expiry);
    }

    /// @notice One-click revoke. Takes effect immediately for any pending agent action.
    function revokeOperator(address operator) external {
        delete _operators[msg.sender][operator];
        emit OperatorRevoked(msg.sender, operator);
    }

    function getOperator(address client, address operator) external view returns (OperatorGrant memory) {
        return _operators[client][operator];
    }

    /// @return active whether the grant is live, remaining USDT left this period, resetsAt next reset (0 if none)
    function operatorAllowance(address client, address operator)
        public
        view
        returns (bool active, uint256 remaining, uint64 resetsAt)
    {
        OperatorGrant memory g = _operators[client][operator];
        if (g.expiry <= block.timestamp) return (false, 0, 0);
        uint128 spent = g.spent;
        if (g.period != 0) {
            uint64 elapsedPeriods = (uint64(block.timestamp) - g.periodStart) / g.period;
            if (elapsedPeriods > 0) spent = 0;
            resetsAt = g.periodStart + (elapsedPeriods + 1) * g.period;
        }
        active = true;
        remaining = g.cap > spent ? g.cap - spent : 0;
    }

    // ─────────────────────────────────────────────────────────────── contributions

    function _canManage(address client) internal view returns (bool) {
        return msg.sender == client || isApprover[client][msg.sender];
    }

    /// @notice Record a contribution for `client`. Caller must be the client or one of its approvers.
    ///         Auto-approves when the client enabled a threshold and the amount is at or under it.
    function createContribution(address client, bytes32 contributorKey_, uint256 amountCngn, bytes32 descriptionHash)
        external
        returns (bytes32 id)
    {
        if (!_canManage(client)) revert NotAuthorized();
        if (amountCngn == 0) revert ZeroAmount();
        Contributor storage who = _contributors[contributorKey_];
        if (who.status == ContributorStatus.None) revert UnknownContributor();
        if (who.status != ContributorStatus.Active) revert ContributorNotActive();

        id = keccak256(abi.encode(block.chainid, address(this), client, ++clientNonce[client]));
        bool auto_ = autoApproveThreshold[client] != 0 && amountCngn <= autoApproveThreshold[client];

        _contributions[id] = Contribution({
            id: id,
            client: client,
            contributorKey: contributorKey_,
            amountCngn: amountCngn,
            descriptionHash: descriptionHash,
            status: auto_ ? ContributionStatus.Approved : ContributionStatus.Pending,
            approver: auto_ ? msg.sender : address(0),
            createdAt: uint64(block.timestamp),
            paidAt: 0,
            usdtPaid: 0
        });
        _contributionIds.push(id);

        emit ContributionCreated(id, client, contributorKey_, amountCngn, descriptionHash);
        if (auto_) emit ContributionApproved(id, msg.sender, true);
    }

    function approveContribution(bytes32 id) external {
        Contribution storage c = _get(id);
        if (!_canManage(c.client)) revert NotAuthorized();
        if (c.status != ContributionStatus.Pending) revert BadStatus(c.status);
        c.status = ContributionStatus.Approved;
        c.approver = msg.sender;
        emit ContributionApproved(id, msg.sender, false);
    }

    function rejectContribution(bytes32 id) external {
        Contribution storage c = _get(id);
        if (!_canManage(c.client)) revert NotAuthorized();
        if (c.status != ContributionStatus.Pending && c.status != ContributionStatus.Approved) {
            revert BadStatus(c.status);
        }
        c.status = ContributionStatus.Rejected;
        emit ContributionRejected(id, msg.sender);
    }

    /// @notice Atomically settle an approved contribution: pull up to `maxUsdtIn` USDT from the client,
    ///         swap to exactly `amountCngn` cNGN delivered to the contributor, refund the remainder.
    /// @param maxUsdtIn slippage bound taken from the firm FX quote (+ tolerance)
    /// @param fxData opaque quote payload forwarded to the FX adapter (e.g. Textile signed RFQ)
    function executePayout(bytes32 id, uint256 maxUsdtIn, bytes calldata fxData)
        external
        nonReentrant
        returns (uint256 usdtSpent)
    {
        Contribution storage c = _get(id);
        if (c.status != ContributionStatus.Approved) revert BadStatus(c.status);
        Contributor storage who = _contributors[c.contributorKey];
        if (who.status != ContributorStatus.Active) revert ContributorNotActive();

        address client = c.client;
        OperatorGrant storage g = _operators[client][msg.sender];
        bool viaOperator = msg.sender != client;
        if (viaOperator) _reserve(g, maxUsdtIn);

        // effects before interactions — the id can never be paid twice
        c.status = ContributionStatus.Paid;
        c.paidAt = uint64(block.timestamp);

        address recipient = who.payoutAddress;
        uint256 amountOut = c.amountCngn;

        uint256 usdtBefore = usdt.balanceOf(address(this));
        uint256 cngnBefore = cngn.balanceOf(recipient);

        usdt.safeTransferFrom(client, address(this), maxUsdtIn);
        usdt.forceApprove(address(fxAdapter), maxUsdtIn);
        fxAdapter.swapExactOut(address(usdt), address(cngn), amountOut, maxUsdtIn, recipient, fxData);
        usdt.forceApprove(address(fxAdapter), 0);

        uint256 delivered = cngn.balanceOf(recipient) - cngnBefore;
        if (delivered < amountOut) revert Underdelivered(delivered, amountOut);

        uint256 usdtAfter = usdt.balanceOf(address(this));
        uint256 leftover = usdtAfter - usdtBefore; // unspent part of maxUsdtIn (allowance bounds the pull)
        usdtSpent = maxUsdtIn - leftover;
        if (leftover != 0) usdt.safeTransfer(client, leftover);

        if (viaOperator) g.spent = g.spent - uint128(maxUsdtIn) + uint128(usdtSpent); // charge actual
        c.usdtPaid = usdtSpent;

        emit PayoutExecuted(id, client, recipient, c.contributorKey, amountOut, usdtSpent, msg.sender, attributionTag);
    }

    function _reserve(OperatorGrant storage g, uint256 amount) internal {
        if (g.expiry <= block.timestamp) revert OperatorInactive();
        if (g.period != 0) {
            uint64 elapsedPeriods = (uint64(block.timestamp) - g.periodStart) / g.period;
            if (elapsedPeriods > 0) {
                g.periodStart += elapsedPeriods * g.period;
                g.spent = 0;
            }
        }
        uint256 remaining = g.cap > g.spent ? g.cap - g.spent : 0;
        if (amount > remaining) revert CapExceeded(remaining, amount);
        g.spent += uint128(amount);
    }

    function _get(bytes32 id) internal view returns (Contribution storage c) {
        c = _contributions[id];
        if (c.status == ContributionStatus.None) revert UnknownContribution();
    }

    // ─────────────────────────────────────────────────────────────── views

    function getContribution(bytes32 id) external view returns (Contribution memory) {
        return _contributions[id];
    }

    function contributionCount() external view returns (uint256) {
        return _contributionIds.length;
    }

    /// @notice Newest-first page of contributions for dashboards and the public ledger.
    function getContributions(uint256 offset, uint256 limit) external view returns (Contribution[] memory page) {
        uint256 n = _contributionIds.length;
        if (offset >= n) return new Contribution[](0);
        uint256 end = offset + limit > n ? n : offset + limit;
        page = new Contribution[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _contributions[_contributionIds[n - 1 - i]];
        }
    }
}
