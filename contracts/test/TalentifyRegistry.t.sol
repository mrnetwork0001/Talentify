// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TalentifyRegistry} from "../src/TalentifyRegistry.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockFxAdapter} from "../src/mocks/MockFxAdapter.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";
import {IFxAdapter} from "../src/interfaces/IFxAdapter.sol";

contract TalentifyRegistryTest is Test {
    TalentifyRegistry reg;
    MockERC20 usdt;
    MockERC20 cngn;
    MockFxAdapter fx;

    address agent = makeAddr("agent");
    address client = makeAddr("client");
    address approver = makeAddr("approver");
    address ada = makeAddr("ada");
    address tunde = makeAddr("tunde");
    address stranger = makeAddr("stranger");

    bytes32 adaKey;
    uint256 constant NGN = 1e6; // cNGN has 6 decimals in these tests
    uint256 constant USD = 1e6;

    function setUp() public {
        usdt = new MockERC20("Tether USD", "USDT", 6);
        cngn = new MockERC20("cNGN", "cNGN", 6);
        fx = new MockFxAdapter(1500e18, 2); // 1 USDT = 1500 cNGN, 0.02% fee
        reg = new TalentifyRegistry(IERC20(address(usdt)), IERC20(address(cngn)), fx, "celo_talentify_v1");
        reg.setVerifier(agent, true);

        vm.prank(agent);
        adaKey = reg.registerContributor("self:ada", ada, "ada-dev");

        usdt.mint(client, 1_000 * USD);
        vm.startPrank(client);
        usdt.approve(address(reg), type(uint256).max);
        reg.grantOperator(agent, uint128(100 * USD), 7 days, uint64(block.timestamp + 30 days));
        reg.setApprover(approver, true);
        vm.stopPrank();
    }

    function _create(uint256 amountCngn) internal returns (bytes32) {
        vm.prank(client);
        return reg.createContribution(client, adaKey, amountCngn, keccak256("fixed docs"));
    }

    function _approved(uint256 amountCngn) internal returns (bytes32 id) {
        id = _create(amountCngn);
        vm.prank(approver);
        reg.approveContribution(id);
    }

    function _quote(uint256 amountCngn) internal view returns (uint256 amountIn) {
        (amountIn,) = fx.quoteExactOut(address(usdt), address(cngn), amountCngn);
    }

    // ───────────────────────── happy path

    function test_fullFlow_operatorPaysExactCngn() public {
        bytes32 id = _approved(30_000 * NGN); // ≈ $20
        uint256 q = _quote(30_000 * NGN);
        uint256 maxIn = q * 102 / 100; // 2% tolerance

        vm.prank(agent);
        uint256 spent = reg.executePayout(id, maxIn, "");

        assertEq(spent, q, "charged the quote, not the max");
        assertEq(cngn.balanceOf(ada), 30_000 * NGN, "exact cNGN delivered");
        assertEq(usdt.balanceOf(client), 1_000 * USD - q, "leftover refunded");
        assertEq(usdt.balanceOf(address(reg)), 0, "registry holds nothing");

        TalentifyRegistry.Contribution memory c = reg.getContribution(id);
        assertEq(uint8(c.status), uint8(TalentifyRegistry.ContributionStatus.Paid));
        assertEq(c.usdtPaid, q);
        (, uint256 remaining,) = reg.operatorAllowance(client, agent);
        assertEq(remaining, 100 * USD - q, "cap charged actual spend");
    }

    function test_clientCanPayDirectlyWithoutOperatorCap() public {
        bytes32 id = _approved(300_000 * NGN); // $200 > operator cap
        uint256 q = _quote(300_000 * NGN);
        vm.prank(client);
        reg.executePayout(id, q, "");
        assertEq(cngn.balanceOf(ada), 300_000 * NGN);
    }

    function test_emitsTaggedPayoutEvent() public {
        bytes32 id = _approved(1_500 * NGN);
        uint256 q = _quote(1_500 * NGN);
        vm.expectEmit(true, true, true, true);
        emit TalentifyRegistry.PayoutExecuted(
            id, client, ada, adaKey, 1_500 * NGN, q, agent, bytes32("celo_talentify_v1")
        );
        vm.prank(agent);
        reg.executePayout(id, q, "");
    }

    // ───────────────────────── gating

    function test_cannotDoublePay() public {
        bytes32 id = _approved(1_500 * NGN);
        uint256 q = _quote(1_500 * NGN);
        vm.prank(agent);
        reg.executePayout(id, q, "");
        vm.expectRevert(
            abi.encodeWithSelector(
                TalentifyRegistry.BadStatus.selector, TalentifyRegistry.ContributionStatus.Paid
            )
        );
        vm.prank(agent);
        reg.executePayout(id, q, "");
    }

    function test_cannotPayPending() public {
        bytes32 id = _create(1_500 * NGN);
        vm.expectRevert(
            abi.encodeWithSelector(
                TalentifyRegistry.BadStatus.selector, TalentifyRegistry.ContributionStatus.Pending
            )
        );
        vm.prank(agent);
        reg.executePayout(id, 10 * USD, "");
    }

    function test_cannotPayRejected() public {
        bytes32 id = _approved(1_500 * NGN);
        vm.prank(client);
        reg.rejectContribution(id);
        vm.expectRevert(
            abi.encodeWithSelector(
                TalentifyRegistry.BadStatus.selector, TalentifyRegistry.ContributionStatus.Rejected
            )
        );
        vm.prank(agent);
        reg.executePayout(id, 10 * USD, "");
    }

    function test_unverifiedContributorCannotBeAdded() public {
        vm.expectRevert(TalentifyRegistry.UnknownContributor.selector);
        vm.prank(client);
        reg.createContribution(client, keccak256("self:nobody"), 1 * NGN, bytes32(0));
    }

    function test_suspendedContributorCannotBePaid() public {
        bytes32 id = _approved(1_500 * NGN);
        vm.prank(agent);
        reg.updateContributor(adaKey, ada, TalentifyRegistry.ContributorStatus.Suspended);
        vm.expectRevert(TalentifyRegistry.ContributorNotActive.selector);
        vm.prank(agent);
        reg.executePayout(id, 10 * USD, "");
    }

    function test_onlyVerifierRegisters() public {
        vm.expectRevert(TalentifyRegistry.NotVerifier.selector);
        vm.prank(stranger);
        reg.registerContributor("self:tunde", tunde, "");
    }

    function test_duplicateSelfIdOrAddressRejected() public {
        vm.startPrank(agent);
        vm.expectRevert(TalentifyRegistry.ContributorExists.selector);
        reg.registerContributor("self:ada", tunde, "");
        vm.expectRevert(TalentifyRegistry.PayoutAddressInUse.selector);
        reg.registerContributor("self:tunde", ada, "");
        vm.stopPrank();
    }

    function test_strangerCannotCreateOrApprove() public {
        vm.expectRevert(TalentifyRegistry.NotAuthorized.selector);
        vm.prank(stranger);
        reg.createContribution(client, adaKey, 1 * NGN, bytes32(0));

        bytes32 id = _create(1 * NGN);
        vm.expectRevert(TalentifyRegistry.NotAuthorized.selector);
        vm.prank(stranger);
        reg.approveContribution(id);
    }

    function test_autoApproveUnderThreshold() public {
        vm.prank(client);
        reg.setAutoApproveThreshold(5_000 * NGN);
        bytes32 small = _create(5_000 * NGN);
        bytes32 big = _create(5_001 * NGN);
        assertEq(uint8(reg.getContribution(small).status), uint8(TalentifyRegistry.ContributionStatus.Approved));
        assertEq(uint8(reg.getContribution(big).status), uint8(TalentifyRegistry.ContributionStatus.Pending));
    }

    // ───────────────────────── session / operator guardrails

    function test_operatorCapEnforced() public {
        bytes32 id = _approved(300_000 * NGN); // ≈ $200 > $100 cap
        uint256 q = _quote(300_000 * NGN);
        vm.expectRevert(abi.encodeWithSelector(TalentifyRegistry.CapExceeded.selector, 100 * USD, q));
        vm.prank(agent);
        reg.executePayout(id, q, "");
    }

    function test_operatorCapResetsEachPeriod() public {
        uint256 amt = 135_000 * NGN; // ≈ $90
        uint256 q = _quote(amt);
        bytes32 a = _approved(amt);
        bytes32 b = _approved(amt);
        vm.prank(agent);
        reg.executePayout(a, q, "");

        vm.expectRevert();
        vm.prank(agent);
        reg.executePayout(b, q, "");

        vm.warp(block.timestamp + 7 days);
        vm.prank(agent);
        reg.executePayout(b, q, "");
        assertEq(cngn.balanceOf(ada), 2 * amt);
    }

    function test_revokedOperatorBlockedImmediately() public {
        bytes32 id = _approved(1_500 * NGN);
        vm.prank(client);
        reg.revokeOperator(agent);
        vm.expectRevert(TalentifyRegistry.OperatorInactive.selector);
        vm.prank(agent);
        reg.executePayout(id, 10 * USD, "");
    }

    function test_expiredOperatorBlocked() public {
        bytes32 id = _approved(1_500 * NGN);
        vm.warp(block.timestamp + 31 days);
        vm.expectRevert(TalentifyRegistry.OperatorInactive.selector);
        vm.prank(agent);
        reg.executePayout(id, 10 * USD, "");
    }

    function test_strangerWithoutGrantBlocked() public {
        bytes32 id = _approved(1_500 * NGN);
        vm.expectRevert(TalentifyRegistry.OperatorInactive.selector);
        vm.prank(stranger);
        reg.executePayout(id, 10 * USD, "");
    }

    // ───────────────────────── atomicity

    function test_slippageRevertsAndNothingMoves() public {
        bytes32 id = _approved(30_000 * NGN);
        uint256 q = _quote(30_000 * NGN);
        vm.expectRevert(bytes("FX: slippage"));
        vm.prank(agent);
        reg.executePayout(id, q - 1, "");

        assertEq(usdt.balanceOf(client), 1_000 * USD, "no USDT moved");
        assertEq(cngn.balanceOf(ada), 0, "no cNGN moved");
        assertEq(uint8(reg.getContribution(id).status), uint8(TalentifyRegistry.ContributionStatus.Approved));
        (, uint256 remaining,) = reg.operatorAllowance(client, agent);
        assertEq(remaining, 100 * USD, "cap untouched");
    }

    function test_underdeliveringAdapterReverts() public {
        fx.setShortDeliver(true);
        bytes32 id = _approved(1_500 * NGN);
        uint256 q = _quote(1_500 * NGN);
        vm.expectRevert(
            abi.encodeWithSelector(TalentifyRegistry.Underdelivered.selector, 1_500 * NGN - 1, 1_500 * NGN)
        );
        vm.prank(agent);
        reg.executePayout(id, q, "");
    }

    function test_onlyOwnerAdmin() public {
        vm.startPrank(stranger);
        vm.expectRevert(TalentifyRegistry.NotOwner.selector);
        reg.setVerifier(stranger, true);
        vm.expectRevert(TalentifyRegistry.NotOwner.selector);
        reg.setFxAdapter(IFxAdapter(stranger));
        vm.stopPrank();
    }

    function test_ledgerPaginationNewestFirst() public {
        bytes32 a = _create(1 * NGN);
        bytes32 b = _create(2 * NGN);
        bytes32 c = _create(3 * NGN);
        TalentifyRegistry.Contribution[] memory page = reg.getContributions(0, 2);
        assertEq(page.length, 2);
        assertEq(page[0].id, c);
        assertEq(page[1].id, b);
        page = reg.getContributions(2, 10);
        assertEq(page.length, 1);
        assertEq(page[0].id, a);
        assertEq(reg.getContributions(5, 10).length, 0);
    }

    function testFuzz_payoutNeverOverchargesOrUnderdelivers(uint96 amountCngn, uint16 tolBps) public {
        amountCngn = uint96(bound(amountCngn, 1, 140_000 * NGN));
        tolBps = uint16(bound(tolBps, 0, 300));
        bytes32 id = _approved(amountCngn);
        uint256 q = _quote(amountCngn);
        uint256 maxIn = q + q * tolBps / 10_000;
        vm.prank(agent);
        uint256 spent = reg.executePayout(id, maxIn, "");
        assertEq(spent, q);
        assertEq(cngn.balanceOf(ada), amountCngn);
        assertEq(usdt.balanceOf(client), 1_000 * USD - q);
    }
}
