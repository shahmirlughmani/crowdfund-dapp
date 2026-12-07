// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Crowdfund} from "../contracts/Crowdfund.sol";

/// A malicious donor that tries to call refund() again while it is being paid (re-entrancy).
contract GreedyDonor {
    Crowdfund immutable fund;
    uint256 public reentries;

    constructor(Crowdfund f) {
        fund = f;
    }

    function give(uint256 id) external payable {
        fund.donate{value: msg.value}(id);
    }

    function steal(uint256 id) external {
        fund.refund(id);
    }

    receive() external payable {
        if (reentries == 0) {
            reentries++;
            fund.refund(1); // blocked: nonReentrant + contribution already set to 0
        }
    }
}

/// Solidity tests (run together with the TypeScript tests by `npm run test -w contracts`).
contract CrowdfundTest is Test {
    Crowdfund fund;
    address creator = makeAddr("creator");
    address ali = makeAddr("ali");

    function setUp() public {
        vm.warp(1_000_000);
        fund = new Crowdfund();
        vm.prank(creator);
        fund.createCampaign("Lab books", "", 1 ether, uint64(block.timestamp + 1 days));
        vm.deal(ali, 10 ether);
    }

    /// Fuzz: for ANY donation amounts, raised = sum of donations, and a failed campaign refunds every wei.
    function testFuzz_RefundReturnsExactlyWhatWasGiven(uint96 a, uint96 b) public {
        vm.assume(a > 0 && b > 0 && uint256(a) + b < 1 ether); // stay below the goal so the campaign fails
        address sara = makeAddr("sara");
        vm.deal(sara, 1 ether);
        vm.prank(ali);
        fund.donate{value: a}(1);
        vm.prank(sara);
        fund.donate{value: b}(1);
        assertEq(fund.getCampaign(1).raised, uint256(a) + b);

        vm.warp(block.timestamp + 1 days);
        uint256 before = ali.balance;
        vm.prank(ali);
        fund.refund(1);
        assertEq(ali.balance - before, a);
        assertEq(fund.getCampaign(1).raised, b);
    }

    function test_ReentrantRefundFails() public {
        GreedyDonor attacker = new GreedyDonor(fund);
        vm.deal(address(attacker), 0);
        attacker.give{value: 0.5 ether}(1);
        vm.prank(ali);
        fund.donate{value: 0.3 ether}(1);
        vm.warp(block.timestamp + 1 days);

        // The nested refund reverts, so the whole transfer fails -> TransferFailed, and nothing is stolen.
        vm.expectRevert(Crowdfund.TransferFailed.selector);
        attacker.steal(1);
        assertEq(address(fund).balance, 0.8 ether);
        assertEq(fund.contributions(1, address(attacker)), 0.5 ether);
    }

    function test_CreatorCannotClaimTwice() public {
        vm.prank(ali);
        fund.donate{value: 1 ether}(1);
        vm.startPrank(creator);
        fund.claim(1);
        vm.expectRevert(abi.encodeWithSelector(Crowdfund.CampaignClosed.selector, 1));
        fund.claim(1);
        vm.stopPrank();
        assertEq(creator.balance, 1 ether);
    }
}
