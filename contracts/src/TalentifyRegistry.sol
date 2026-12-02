// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "./interfaces/IERC20.sol";
import {ISelfAgentRegistry} from "./interfaces/ISelfAgentRegistry.sol";
import {SafeTransfer} from "./lib/SafeTransfer.sol";

/// @title TalentifyRegistry
/// @notice Verified-talent payout rail on Celo.
///
///  - Contributors are verified humans: either registered by a Talentify verifier, or self-registered
///    from a Self Agent ID address, checked on-chain against Self's registry. One contributor per human.
///  - Each contributor picks the local stablecoin they are paid in (cNGN, IDRX, wARS, wBRL, wMXN, wCOP).
///  - Clients record contributions that move pending -> approved -> paid (or rejected).
///  - A client's payer — its Altana smart agentic wallet — settles an approved contribution after
///    converting USD₮ on Textile FX in the same batch: `settle` moves exactly the amount owed to the
///    contributor, once, and only while their Self proof is fresh and their human weekly cap allows.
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
        address payoutToken;
        ContributorStatus status;
        bool selfLinked; // verified on-chain through the Self Agent ID registry
        uint64 verifiedAt;
        uint256 selfAgentNumericId; // Self agent id when selfLinked
        uint256 humanId; // Self human nullifier (0 when unknown)
        string selfAgentId;
        string githubHandle;
    }

    struct Contribution {
        bytes32 id;
        address client;
        bytes32 contributorKey;
        address token;
        uint256 amount;
        bytes32 descriptionHash;
        bytes32 externalRef; // e.g. keccak256("github:owner/repo#123"); unique per client when set
        ContributionStatus status;
        address approver;
        uint64 createdAt;
        uint64 paidAt;
        uint256 usdtIn; // USD₮ the payer converted for this payout (reported by the payer)
        address payer;
    }

    // ─────────────────────────────────────────────────────────────── errors

    error NotOwner();
    error NotVerifier();
    error NotAuthorized();
    error ZeroAddress();
    error EmptySelfId();
    error ContributorExists();
    error PayoutAddressInUse();
    error HumanAlreadyRegistered(uint256 humanId);
    error UnknownContributor();
    error ContributorNotActive();
    error UnsupportedToken(address token);
    error ZeroAmount();
    error DuplicateRef(bytes32 ref);
    error UnknownContribution();
    error BadStatus(ContributionStatus current);
    error NotPayer();
    error SelfRegistryUnset();
    error NotSelfAgent();
    error NotSelfAgentOwner();
    error SelfProofStale();
    error HumanCapExceeded(uint256 remaining, uint256 requested);
    error Underdelivered(uint256 delivered, uint256 expected);

    // ─────────────────────────────────────────────────────────────── events

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event VerifierSet(address indexed verifier, bool allowed);
    event PayoutTokenSet(address indexed token, bool allowed);
    event SelfRegistrySet(address indexed registry);
    event HumanWeeklyCapSet(uint256 capUsdt);
    event ContributorRegistered(
        bytes32 indexed key, string selfAgentId, address indexed payoutAddress, address payoutToken, bool selfLinked
    );
    event ContributorUpdated(bytes32 indexed key, ContributorStatus status);
    event PayoutTokenChosen(bytes32 indexed key, address indexed token);
    event PayerSet(address indexed client, address indexed payer);
    event ApproverSet(address indexed client, address indexed approver, bool allowed);
    event ContributionCreated(
        bytes32 indexed id,
        address indexed client,
        bytes32 indexed contributorKey,
        address token,
        uint256 amount,
        bytes32 descriptionHash,
        bytes32 externalRef
    );
    event ContributionApproved(bytes32 indexed id, address indexed approver);
    event ContributionRejected(bytes32 indexed id, address indexed by);
    event PayoutSettled(
        bytes32 indexed id,
        address indexed client,
        address indexed payoutAddress,
        bytes32 contributorKey,
        address token,
        uint256 amount,
        uint256 usdtIn,
        address payer,
        bytes32 attributionTag
    );

    // ─────────────────────────────────────────────────────────────── state

    bytes32 public immutable attributionTag;
    address public owner;
    ISelfAgentRegistry public selfRegistry;
    uint256 public humanWeeklyCapUsdt; // 0 = no cap

    mapping(address => bool) public isVerifier;
    mapping(address => bool) public isPayoutToken;

    mapping(bytes32 => Contributor) internal _contributors;
    mapping(address => bytes32) public contributorKeyOf; // payout address -> key
    mapping(uint256 => bytes32) public contributorKeyOfHuman; // Self nullifier -> key
    bytes32[] internal _contributorKeys;

    mapping(bytes32 => Contribution) internal _contributions;
    bytes32[] internal _contributionIds;
    mapping(address => uint256) public clientNonce;
    mapping(address => mapping(bytes32 => bytes32)) public contributionByRef; // client => ref => id

    mapping(address => mapping(address => bool)) public isApprover; // client => approver
    mapping(address => address) public payerOf; // client => payer wallet
    mapping(uint256 => mapping(uint256 => uint256)) public humanPaidUsdt; // humanId => week => usdt

    uint256 private _lock = 1;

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

    constructor(address[] memory payoutTokens, ISelfAgentRegistry selfRegistry_, bytes32 attributionTag_) {
        owner = msg.sender;
        isVerifier[msg.sender] = true;
        attributionTag = attributionTag_;
        selfRegistry = selfRegistry_;
        for (uint256 i; i < payoutTokens.length; i++) {
            isPayoutToken[payoutTokens[i]] = true;
            emit PayoutTokenSet(payoutTokens[i], true);
        }
        emit OwnershipTransferred(address(0), msg.sender);
        emit VerifierSet(msg.sender, true);
        emit SelfRegistrySet(address(selfRegistry_));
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

    function setPayoutToken(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        isPayoutToken[token] = allowed;
        emit PayoutTokenSet(token, allowed);
    }

    function setSelfRegistry(ISelfAgentRegistry registry) external onlyOwner {
        selfRegistry = registry;
        emit SelfRegistrySet(address(registry));
    }

    /// @notice Most USD₮ any one verified human can be paid per week, across all clients (0 = off).
    function setHumanWeeklyCap(uint256 capUsdt) external onlyOwner {
        humanWeeklyCapUsdt = capUsdt;
        emit HumanWeeklyCapSet(capUsdt);
    }

    // ─────────────────────────────────────────────────────────────── contributors

    function contributorKey(string memory selfAgentId) public pure returns (bytes32) {
        return keccak256(bytes(selfAgentId));
    }

    /// @notice Verifier path: register a contributor whose identity the Talentify agent checked off-chain.
    function registerContributor(
        string calldata selfAgentId,
        address payoutAddress,
        address payoutToken,
        string calldata githubHandle,
        uint256 humanId
    ) external onlyVerifier returns (bytes32 key) {
        if (bytes(selfAgentId).length == 0) revert EmptySelfId();
        key = _register(selfAgentId, payoutAddress, payoutToken, githubHandle, humanId, false, 0);
    }

    /// @notice Self path: the caller is a Self Agent ID address. Its human proof is checked on-chain,
    ///         the human's nullifier is bound to this contributor, and payouts go to the caller.
    function registerSelfAgent(address payoutToken, string calldata githubHandle) external returns (bytes32 key) {
        (uint256 agentId, uint256 humanId) = _selfCheck(msg.sender);
        key = _register(
            string.concat("self-agent:", _toString(agentId)), msg.sender, payoutToken, githubHandle, humanId, true, agentId
        );
    }

    function _register(
        string memory selfAgentId,
        address payoutAddress,
        address payoutToken,
        string memory githubHandle,
        uint256 humanId,
        bool selfLinked,
        uint256 agentId
    ) internal returns (bytes32 key) {
        if (payoutAddress == address(0)) revert ZeroAddress();
        if (!isPayoutToken[payoutToken]) revert UnsupportedToken(payoutToken);
        key = contributorKey(selfAgentId);
        if (_contributors[key].status != ContributorStatus.None) revert ContributorExists();
        if (contributorKeyOf[payoutAddress] != bytes32(0)) revert PayoutAddressInUse();
        if (humanId != 0) {
            if (contributorKeyOfHuman[humanId] != bytes32(0)) revert HumanAlreadyRegistered(humanId);
            contributorKeyOfHuman[humanId] = key;
        }
        _contributors[key] = Contributor({
            payoutAddress: payoutAddress,
            payoutToken: payoutToken,
            status: ContributorStatus.Active,
            selfLinked: selfLinked,
            verifiedAt: uint64(block.timestamp),
            selfAgentNumericId: agentId,
            humanId: humanId,
            selfAgentId: selfAgentId,
            githubHandle: githubHandle
        });
        contributorKeyOf[payoutAddress] = key;
        _contributorKeys.push(key);
        emit ContributorRegistered(key, selfAgentId, payoutAddress, payoutToken, selfLinked);
    }

    /// @notice A contributor chooses which local stablecoin future contributions are paid in.
    function setMyPayoutToken(address token) external {
        bytes32 key = contributorKeyOf[msg.sender];
        if (key == bytes32(0)) revert UnknownContributor();
        if (!isPayoutToken[token]) revert UnsupportedToken(token);
        _contributors[key].payoutToken = token;
        emit PayoutTokenChosen(key, token);
    }

    function setContributorStatus(bytes32 key, ContributorStatus status) external onlyVerifier {
        Contributor storage c = _contributors[key];
        if (c.status == ContributorStatus.None) revert UnknownContributor();
        if (status == ContributorStatus.None) revert BadStatus(ContributionStatus.None);
        c.status = status;
        emit ContributorUpdated(key, status);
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

    // ─────────────────────────────────────────────────────────────── clients

    /// @notice The wallet allowed to settle this client's payouts — normally its Altana agentic wallet.
    function setPayer(address payer) external {
        payerOf[msg.sender] = payer;
        emit PayerSet(msg.sender, payer);
    }

    function setApprover(address approver, bool allowed) external {
        if (approver == address(0)) revert ZeroAddress();
        isApprover[msg.sender][approver] = allowed;
        emit ApproverSet(msg.sender, approver, allowed);
    }

    function _canManage(address client) internal view returns (bool) {
        return msg.sender == client || isApprover[client][msg.sender];
    }

    // ─────────────────────────────────────────────────────────────── contributions

    /// @notice Record work for `client`, denominated in the contributor's chosen stablecoin.
    function createContribution(
        address client,
        bytes32 contributorKey_,
        uint256 amount,
        bytes32 descriptionHash,
        bytes32 externalRef
    ) external returns (bytes32 id) {
        if (!_canManage(client)) revert NotAuthorized();
        if (amount == 0) revert ZeroAmount();
        Contributor storage who = _contributors[contributorKey_];
        if (who.status == ContributorStatus.None) revert UnknownContributor();
        if (who.status != ContributorStatus.Active) revert ContributorNotActive();
        if (externalRef != bytes32(0) && contributionByRef[client][externalRef] != bytes32(0)) {
            revert DuplicateRef(externalRef);
        }

        id = keccak256(abi.encode(block.chainid, address(this), client, ++clientNonce[client]));
        _contributions[id] = Contribution({
            id: id,
            client: client,
            contributorKey: contributorKey_,
            token: who.payoutToken,
            amount: amount,
            descriptionHash: descriptionHash,
            externalRef: externalRef,
            status: ContributionStatus.Pending,
            approver: address(0),
            createdAt: uint64(block.timestamp),
            paidAt: 0,
            usdtIn: 0,
            payer: address(0)
        });
        _contributionIds.push(id);
        if (externalRef != bytes32(0)) contributionByRef[client][externalRef] = id;
        emit ContributionCreated(id, client, contributorKey_, who.payoutToken, amount, descriptionHash, externalRef);
    }

    function approveContribution(bytes32 id) external {
        Contribution storage c = _get(id);
        if (!_canManage(c.client)) revert NotAuthorized();
        if (c.status != ContributionStatus.Pending) revert BadStatus(c.status);
        c.status = ContributionStatus.Approved;
        c.approver = msg.sender;
        emit ContributionApproved(id, msg.sender);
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

    /// @notice Settle an approved contribution from the client's payer wallet. The payer must hold and have
    ///         approved `amount` of the contribution's token — typically just bought on Textile FX in the same
    ///         batch. Moves exactly `amount` to the contributor, at most once.
    /// @param usdtIn USD₮ the payer converted for this payout; recorded on the receipt and counted against
    ///        the contributor's human weekly cap.
    function settle(bytes32 id, uint256 usdtIn) external nonReentrant {
        Contribution storage c = _get(id);
        if (c.status != ContributionStatus.Approved) revert BadStatus(c.status);
        if (msg.sender != c.client && msg.sender != payerOf[c.client]) revert NotPayer();

        Contributor storage who = _contributors[c.contributorKey];
        if (who.status != ContributorStatus.Active) revert ContributorNotActive();
        if (who.selfLinked) {
            // Self decides who gets paid: the proof must still be fresh at payout time
            if (!selfRegistry.isProofFresh(who.selfAgentNumericId)) revert SelfProofStale();
        }
        if (humanWeeklyCapUsdt != 0 && who.humanId != 0) {
            uint256 week = block.timestamp / 1 weeks;
            uint256 paid = humanPaidUsdt[who.humanId][week];
            uint256 remaining = humanWeeklyCapUsdt > paid ? humanWeeklyCapUsdt - paid : 0;
            if (usdtIn > remaining) revert HumanCapExceeded(remaining, usdtIn);
            humanPaidUsdt[who.humanId][week] = paid + usdtIn;
        }

        c.status = ContributionStatus.Paid;
        c.paidAt = uint64(block.timestamp);
        c.usdtIn = usdtIn;
        c.payer = msg.sender;

        IERC20 token = IERC20(c.token);
        address recipient = who.payoutAddress;
        uint256 before = token.balanceOf(recipient);
        token.safeTransferFrom(msg.sender, recipient, c.amount);
        uint256 delivered = token.balanceOf(recipient) - before;
        if (delivered < c.amount) revert Underdelivered(delivered, c.amount);

        emit PayoutSettled(id, c.client, recipient, c.contributorKey, c.token, c.amount, usdtIn, msg.sender, attributionTag);
    }

    // ─────────────────────────────────────────────────────────────── views

    function humanRemainingThisWeek(uint256 humanId) external view returns (uint256) {
        if (humanWeeklyCapUsdt == 0) return type(uint256).max;
        uint256 paid = humanPaidUsdt[humanId][block.timestamp / 1 weeks];
        return humanWeeklyCapUsdt > paid ? humanWeeklyCapUsdt - paid : 0;
    }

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

    // ─────────────────────────────────────────────────────────────── internals

    /// @notice Self "linked" path: the caller owns Self agent `agentId` (Self generated the agent key and the
    ///         human's own wallet holds the agent NFT). The human proof is checked on-chain, the nullifier is
    ///         bound to this contributor, and payouts go to the caller's wallet.
    function registerSelfOwner(uint256 agentId, address payoutToken, string calldata githubHandle)
        external
        returns (bytes32 key)
    {
        if (address(selfRegistry) == address(0)) revert SelfRegistryUnset();
        if (selfRegistry.ownerOf(agentId) != msg.sender) revert NotSelfAgentOwner();
        if (!selfRegistry.hasHumanProof(agentId)) revert NotSelfAgent();
        if (!selfRegistry.isProofFresh(agentId)) revert SelfProofStale();
        key = _register(
            string.concat("self-agent:", _toString(agentId)),
            msg.sender,
            payoutToken,
            githubHandle,
            selfRegistry.getHumanNullifier(agentId),
            true,
            agentId
        );
    }

    function _selfCheck(address agent) internal view returns (uint256 agentId, uint256 humanId) {
        if (address(selfRegistry) == address(0)) revert SelfRegistryUnset();
        bytes32 agentKey = bytes32(uint256(uint160(agent)));
        agentId = selfRegistry.getAgentId(agentKey);
        if (agentId == 0 || !selfRegistry.isVerifiedAgent(agentKey)) revert NotSelfAgent();
        if (!selfRegistry.isProofFresh(agentId)) revert SelfProofStale();
        humanId = selfRegistry.getHumanNullifier(agentId);
    }

    function _get(bytes32 id) internal view returns (Contribution storage c) {
        c = _contributions[id];
        if (c.status == ContributionStatus.None) revert UnknownContribution();
    }

    function _toString(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 len;
        for (uint256 t = v; t != 0; t /= 10) len++;
        bytes memory b = new bytes(len);
        while (v != 0) {
            b[--len] = bytes1(uint8(48 + (v % 10)));
            v /= 10;
        }
        return string(b);
    }
}
