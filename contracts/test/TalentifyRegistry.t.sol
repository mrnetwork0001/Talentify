// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TalentifyRegistry} from "../src/TalentifyRegistry.sol";
import {ISelfAgentRegistry} from "../src/interfaces/ISelfAgentRegistry.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockAgentWallet} from "../src/mocks/MockAgentWallet.sol";
import {MockTextileReactor} from "../src/mocks/MockTextileReactor.sol";
import {MockSelfAgentRegistry} from "../src/mocks/MockSelfAgentRegistry.sol";
import {MockErc8004Identity, MockErc8004Reputation} from "../src/mocks/MockErc8004.sol";

contract TalentifyRegistryTest is Test {
    TalentifyRegistry reg;
    MockERC20 usdt;
    MockERC20 cngn;
    MockERC20 idrx;
    MockERC20 wars;
    MockTextileReactor reactor;
    MockSelfAgentRegistry self;
    MockAgentWallet wallet;
    MockErc8004Identity identity;
    MockErc8004Reputation reputation;

    address agent = makeAddr("agent");
    address client = makeAddr("client");
    address ada = makeAddr("ada");
    address bola = makeAddr("bola");
    address stranger = makeAddr("stranger");

    bytes32 adaKey;
    bytes32 bolaKey;
    uint256 agentId8004;
    uint256 nonce;

    uint256 constant USD = 1e6;

    function setUp() public {
        usdt = new MockERC20("Tether USD", "USDT", 6);
        cngn = new MockERC20("cNGN", "cNGN", 6);
        idrx = new MockERC20("IDRX", "IDRX", 2);
        wars = new MockERC20("Peso Argentino", "wARS", 18);
        reactor = new MockTextileReactor();
        self = new MockSelfAgentRegistry();
        identity = new MockErc8004Identity();
        reputation = new MockErc8004Reputation(identity);

        address[] memory tokens = new address[](3);
        tokens[0] = address(cngn);
        tokens[1] = address(idrx);
        tokens[2] = address(wars);
        reg = new TalentifyRegistry(tokens, ISelfAgentRegistry(address(self)), "celo_talentify");
        reg.setVerifier(agent, true);

        vm.prank(agent);
        agentId8004 = identity.register("https://talentify.example/.well-known/agent-registration.json");

        // contributor via verifier, paid in cNGN
        vm.prank(agent);
        adaKey = reg.registerContributor("self:ada", ada, address(cngn), "ada-dev", 111);

        // contributor via Self Agent ID, paid in wARS (18 decimals)
        self.registerAgent(bola, 222, uint64(block.timestamp + 30 days));
        vm.prank(bola);
        bolaKey = reg.registerSelfAgent(address(wars), "bola");

        // client's agentic wallet: session for the Talentify agent, $100/week cap on USD₮
        wallet = new MockAgentWallet(client);
        address[] memory targets = new address[](7);
        targets[0] = address(usdt);
        targets[1] = address(reactor);
        targets[2] = address(cngn);
        targets[3] = address(idrx);
        targets[4] = address(wars);
        targets[5] = address(reg);
        targets[6] = address(reputation);
        vm.startPrank(client);
        wallet.grantSession(agent, uint64(block.timestamp + 30 days), targets, address(usdt), uint128(100 * USD), 7 days);
        reg.setPayer(address(wallet));
        reg.setApprover(agent, true);
        vm.stopPrank();
        usdt.mint(address(wallet), 1_000 * USD);
    }

    // ───────────────────────── helpers

    function _create(bytes32 key, uint256 amount) internal returns (bytes32) {
        vm.prank(client);
        return reg.createContribution(client, key, amount, keccak256("work"), bytes32(0));
    }

    function _approved(bytes32 key, uint256 amount) internal returns (bytes32 id) {
        id = _create(key, amount);
        vm.prank(client);
        reg.approveContribution(id);
    }

    function _order(address buyToken, uint256 usdtIn, uint256 amountOut) internal returns (MockTextileReactor.Order memory) {
        return MockTextileReactor.Order(
            address(wallet), address(usdt), buyToken, usdtIn, amountOut, block.timestamp + 60, bytes32(++nonce)
        );
    }

    /// The batch the Talentify agent sends through the wallet's session key.
    function _payoutCalls(bytes32 id, address token, uint256 amount, uint256 usdtIn, bool feedback)
        internal
        returns (MockAgentWallet.Call[] memory calls)
    {
        calls = new MockAgentWallet.Call[](feedback ? 5 : 4);
        calls[0] = MockAgentWallet.Call(address(usdt), 0, abi.encodeCall(usdt.approve, (address(reactor), usdtIn)));
        calls[1] = MockAgentWallet.Call(address(reactor), 0, abi.encodeCall(reactor.fill, (_order(token, usdtIn, amount))));
        calls[2] = MockAgentWallet.Call(token, 0, abi.encodeCall(MockERC20.approve, (address(reg), amount)));
        calls[3] = MockAgentWallet.Call(address(reg), 0, abi.encodeCall(reg.settle, (id, usdtIn)));
        if (feedback) {
            calls[4] = MockAgentWallet.Call(
                address(reputation),
                0,
                abi.encodeCall(reputation.giveFeedback, (agentId8004, 100, 0, "payout", "cNGN", "", "", bytes32(0)))
            );
        }
    }

    function _pay(bytes32 id, address token, uint256 amount, uint256 usdtIn) internal {
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, token, amount, usdtIn, false);
        vm.prank(agent);
        wallet.execute(calls);
    }

    // ───────────────────────── happy paths

    function test_walletSwapsOnTextileAndSettlesExactly() public {
        bytes32 id = _approved(adaKey, 30_000e6);
        _pay(id, address(cngn), 30_000e6, 20 * USD);

        assertEq(cngn.balanceOf(ada), 30_000e6, "exact cNGN delivered");
        assertEq(cngn.balanceOf(address(wallet)), 0, "nothing left in wallet");
        assertEq(usdt.balanceOf(address(wallet)), 980 * USD, "USDT debited");
        TalentifyRegistry.Contribution memory c = reg.getContribution(id);
        assertEq(uint8(c.status), uint8(TalentifyRegistry.ContributionStatus.Paid));
        assertEq(c.usdtIn, 20 * USD);
        assertEq(c.payer, address(wallet));
        assertEq(c.token, address(cngn));
    }

    function test_payoutInEighteenDecimalWfiat() public {
        bytes32 id = _approved(bolaKey, 25_000e18);
        _pay(id, address(wars), 25_000e18, 21 * USD);
        assertEq(wars.balanceOf(bola), 25_000e18);
    }

    function test_reputationFeedbackInSameBatch() public {
        bytes32 id = _approved(adaKey, 1_500e6);
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(cngn), 1_500e6, 1 * USD, true);
        vm.prank(agent);
        wallet.execute(calls);
        assertEq(reputation.feedbackCount(agentId8004), 1);
        assertEq(reputation.getClients(agentId8004)[0], address(wallet));
    }

    function test_agentCannotRateItself() public {
        vm.expectRevert(bytes("Self-feedback not allowed"));
        vm.prank(agent);
        reputation.giveFeedback(agentId8004, 100, 0, "", "", "", "", bytes32(0));
    }

    function test_payrollBatchOneQuoteManyPayouts() public {
        vm.prank(agent);
        bytes32 tundeKey = reg.registerContributor("self:tunde", makeAddr("tunde"), address(cngn), "", 333);
        bytes32 a = _approved(adaKey, 10_000e6);
        bytes32 b = _approved(tundeKey, 20_000e6);

        MockAgentWallet.Call[] memory calls = new MockAgentWallet.Call[](5);
        calls[0] = MockAgentWallet.Call(address(usdt), 0, abi.encodeCall(usdt.approve, (address(reactor), 21 * USD)));
        calls[1] = MockAgentWallet.Call(address(reactor), 0, abi.encodeCall(reactor.fill, (_order(address(cngn), 21 * USD, 30_000e6))));
        calls[2] = MockAgentWallet.Call(address(cngn), 0, abi.encodeCall(cngn.approve, (address(reg), 30_000e6)));
        calls[3] = MockAgentWallet.Call(address(reg), 0, abi.encodeCall(reg.settle, (a, 7 * USD)));
        calls[4] = MockAgentWallet.Call(address(reg), 0, abi.encodeCall(reg.settle, (b, 14 * USD)));
        vm.prank(agent);
        wallet.execute(calls);

        assertEq(cngn.balanceOf(ada), 10_000e6);
        assertEq(cngn.balanceOf(makeAddr("tunde")), 20_000e6);
    }

    function test_contributorChoosesCurrency() public {
        bytes32 before = _create(adaKey, 1_000e6);
        vm.prank(ada);
        reg.setMyPayoutToken(address(idrx));
        bytes32 later = _create(adaKey, 50_000_00);
        assertEq(reg.getContribution(before).token, address(cngn), "existing work keeps its currency");
        assertEq(reg.getContribution(later).token, address(idrx));
        assertEq(reg.getContributor(adaKey).payoutToken, address(idrx));
    }

    // ───────────────────────── gating

    function test_unsupportedCurrencyRejected() public {
        vm.expectRevert(abi.encodeWithSelector(TalentifyRegistry.UnsupportedToken.selector, address(usdt)));
        vm.prank(ada);
        reg.setMyPayoutToken(address(usdt));
    }

    function test_cannotDoublePay() public {
        bytes32 id = _approved(adaKey, 1_500e6);
        _pay(id, address(cngn), 1_500e6, 1 * USD);
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(cngn), 1_500e6, 1 * USD, false);
        vm.expectRevert();
        vm.prank(agent);
        wallet.execute(calls);
        assertEq(cngn.balanceOf(ada), 1_500e6, "paid exactly once");
    }

    function test_onlyPayerCanSettle() public {
        bytes32 id = _approved(adaKey, 1_500e6);
        cngn.mint(stranger, 1_500e6);
        vm.startPrank(stranger);
        cngn.approve(address(reg), 1_500e6);
        vm.expectRevert(TalentifyRegistry.NotPayer.selector);
        reg.settle(id, 0);
        vm.stopPrank();
    }

    function test_batchIsAtomicWhenSettleFails() public {
        bytes32 id = _create(adaKey, 1_500e6); // pending, not approved
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(cngn), 1_500e6, 1 * USD, false);
        vm.expectRevert();
        vm.prank(agent);
        wallet.execute(calls);
        assertEq(usdt.balanceOf(address(wallet)), 1_000 * USD, "no USDT moved");
        assertEq(cngn.balanceOf(ada), 0, "no cNGN moved");
    }

    function test_duplicateExternalRefRejected() public {
        bytes32 ref = keccak256("github:acme/app#42");
        vm.startPrank(agent);
        reg.createContribution(client, adaKey, 1e6, bytes32(0), ref);
        vm.expectRevert(abi.encodeWithSelector(TalentifyRegistry.DuplicateRef.selector, ref));
        reg.createContribution(client, adaKey, 1e6, bytes32(0), ref);
        vm.stopPrank();
    }

    function test_strangerCannotCreateOrApprove() public {
        vm.expectRevert(TalentifyRegistry.NotAuthorized.selector);
        vm.prank(stranger);
        reg.createContribution(client, adaKey, 1e6, bytes32(0), bytes32(0));
        bytes32 id = _create(adaKey, 1e6);
        vm.expectRevert(TalentifyRegistry.NotAuthorized.selector);
        vm.prank(stranger);
        reg.approveContribution(id);
    }

    function test_suspendedContributorCannotBePaid() public {
        bytes32 id = _approved(adaKey, 1_500e6);
        vm.prank(agent);
        reg.setContributorStatus(adaKey, TalentifyRegistry.ContributorStatus.Suspended);
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(cngn), 1_500e6, 1 * USD, false);
        vm.expectRevert();
        vm.prank(agent);
        wallet.execute(calls);
    }

    // ───────────────────────── Self Agent ID

    function test_selfAgentRegistrationBindsHuman() public view {
        TalentifyRegistry.Contributor memory c = reg.getContributor(bolaKey);
        assertTrue(c.selfLinked);
        assertEq(c.humanId, 222);
        assertEq(c.payoutAddress, bola);
        assertEq(c.selfAgentId, "self-agent:1");
        assertEq(reg.contributorKeyOfHuman(222), bolaKey);
    }

    function test_unregisteredAgentCannotSelfRegister() public {
        vm.expectRevert(TalentifyRegistry.NotSelfAgent.selector);
        vm.prank(stranger);
        reg.registerSelfAgent(address(cngn), "");
    }

    function test_staleProofCannotRegister() public {
        address kemi = makeAddr("kemi");
        self.registerAgent(kemi, 444, uint64(block.timestamp));
        vm.expectRevert(TalentifyRegistry.SelfProofStale.selector);
        vm.prank(kemi);
        reg.registerSelfAgent(address(cngn), "");
    }

    function test_oneContributorPerHuman() public {
        address bolaSecond = makeAddr("bola-second-agent");
        self.registerAgent(bolaSecond, 222, uint64(block.timestamp + 30 days)); // same nullifier
        vm.expectRevert(abi.encodeWithSelector(TalentifyRegistry.HumanAlreadyRegistered.selector, 222));
        vm.prank(bolaSecond);
        reg.registerSelfAgent(address(cngn), "");
    }

    function test_linkedSelfAgentOwnerRegistersWithOwnWallet() public {
        address ifeWallet = makeAddr("ife-metamask");
        address ifeAgentKey = makeAddr("ife-self-generated-key");
        uint256 agentId = self.registerLinkedAgent(ifeAgentKey, ifeWallet, 555, uint64(block.timestamp + 30 days));
        vm.prank(ifeWallet);
        bytes32 key = reg.registerSelfOwner(agentId, address(wars), "ife");
        TalentifyRegistry.Contributor memory c = reg.getContributor(key);
        assertTrue(c.selfLinked);
        assertEq(c.payoutAddress, ifeWallet);
        assertEq(c.humanId, 555);
        assertEq(c.selfAgentNumericId, agentId);
    }

    function test_onlyTheSelfAgentOwnerCanRegisterIt() public {
        uint256 agentId =
            self.registerLinkedAgent(makeAddr("k"), makeAddr("owner"), 556, uint64(block.timestamp + 30 days));
        vm.expectRevert(TalentifyRegistry.NotSelfAgentOwner.selector);
        vm.prank(stranger);
        reg.registerSelfOwner(agentId, address(cngn), "");
    }

    function test_linkedOwnerNeedsFreshProofAndOneHuman() public {
        address w = makeAddr("w");
        uint256 stale = self.registerLinkedAgent(makeAddr("k1"), w, 557, uint64(block.timestamp));
        vm.expectRevert(TalentifyRegistry.SelfProofStale.selector);
        vm.prank(w);
        reg.registerSelfOwner(stale, address(cngn), "");

        address w2 = makeAddr("w2");
        uint256 dup = self.registerLinkedAgent(makeAddr("k2"), w2, 222, uint64(block.timestamp + 30 days)); // bola's human
        vm.expectRevert(abi.encodeWithSelector(TalentifyRegistry.HumanAlreadyRegistered.selector, 222));
        vm.prank(w2);
        reg.registerSelfOwner(dup, address(cngn), "");
    }

    function test_payoutRequiresFreshSelfProof() public {
        bytes32 id = _approved(bolaKey, 1_000e18);
        self.expireProof(1);
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(wars), 1_000e18, 1 * USD, false);
        // settle() is call 3 of the batch; it must fail for exactly this reason
        vm.expectRevert(
            abi.encodeWithSelector(
                MockAgentWallet.CallFailed.selector, 3, abi.encodeWithSelector(TalentifyRegistry.SelfProofStale.selector)
            )
        );
        vm.prank(agent);
        wallet.execute(calls);
    }

    function test_humanWeeklyCapLimitsPayouts() public {
        reg.setHumanWeeklyCap(30 * USD);
        bytes32 a = _approved(adaKey, 1_000e6);
        bytes32 b = _approved(adaKey, 1_000e6);
        _pay(a, address(cngn), 1_000e6, 20 * USD);
        assertEq(reg.humanRemainingThisWeek(111), 10 * USD);

        MockAgentWallet.Call[] memory calls = _payoutCalls(b, address(cngn), 1_000e6, 20 * USD, false);
        vm.expectRevert();
        vm.prank(agent);
        wallet.execute(calls);

        vm.warp(block.timestamp + 7 days);
        _pay(b, address(cngn), 1_000e6, 20 * USD);
        assertEq(cngn.balanceOf(ada), 2_000e6);
    }

    // ───────────────────────── Altana-style session guardrails

    function test_sessionCapEnforced() public {
        bytes32 id = _approved(adaKey, 200_000e6);
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(cngn), 200_000e6, 150 * USD, false);
        vm.expectRevert(abi.encodeWithSelector(MockAgentWallet.CapExceeded.selector, 100 * USD, 150 * USD));
        vm.prank(agent);
        wallet.execute(calls);
    }

    function test_sessionRevokedInOneTx() public {
        bytes32 id = _approved(adaKey, 1_000e6);
        vm.prank(client);
        wallet.revokeSession();
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(cngn), 1_000e6, 1 * USD, false);
        vm.expectRevert(MockAgentWallet.SessionInactive.selector);
        vm.prank(agent);
        wallet.execute(calls);
    }

    function test_sessionExpires() public {
        bytes32 id = _approved(adaKey, 1_000e6);
        vm.warp(block.timestamp + 31 days);
        MockAgentWallet.Call[] memory calls = _payoutCalls(id, address(cngn), 1_000e6, 1 * USD, false);
        vm.expectRevert(MockAgentWallet.SessionInactive.selector);
        vm.prank(agent);
        wallet.execute(calls);
    }

    function test_sessionAllowlistEnforced() public {
        MockAgentWallet.Call[] memory calls = new MockAgentWallet.Call[](1);
        calls[0] = MockAgentWallet.Call(stranger, 0, "");
        vm.expectRevert(abi.encodeWithSelector(MockAgentWallet.TargetNotAllowed.selector, stranger));
        vm.prank(agent);
        wallet.execute(calls);
    }

    function test_reactorOrderBoundToTaker() public {
        MockTextileReactor.Order memory o = _order(address(cngn), 1 * USD, 1_000e6);
        vm.expectRevert(bytes("reactor: not taker"));
        vm.prank(stranger);
        reactor.fill(o);
    }

    // ───────────────────────── views & fuzz

    function test_ledgerPaginationNewestFirst() public {
        bytes32 a = _create(adaKey, 1);
        bytes32 b = _create(adaKey, 2);
        bytes32 c = _create(adaKey, 3);
        TalentifyRegistry.Contribution[] memory page = reg.getContributions(0, 2);
        assertEq(page.length, 2);
        assertEq(page[0].id, c);
        assertEq(page[1].id, b);
        assertEq(reg.getContributions(2, 10)[0].id, a);
        assertEq(reg.getContributions(5, 10).length, 0);
    }

    function testFuzz_settlementDeliversExactly(uint96 amount, uint32 usdtIn) public {
        amount = uint96(bound(amount, 1, 1e30));
        usdtIn = uint32(bound(usdtIn, 0, 100 * USD));
        bytes32 id = _approved(bolaKey, amount);
        _pay(id, address(wars), amount, usdtIn);
        assertEq(wars.balanceOf(bola), amount);
        assertEq(usdt.balanceOf(address(wallet)), 1_000 * USD - usdtIn);
    }
}
