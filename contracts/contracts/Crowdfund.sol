// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Crowdfund - small all-or-nothing crowdfunding campaigns.
/// @notice Anyone can start a campaign with an ETH goal and a deadline. Anyone can donate until the deadline.
///         - Goal reached  -> the creator claims the money (this closes the campaign).
///         - Goal missed when the deadline passes, or the creator cancels -> every donor takes their own ETH back.
///         Every state change emits an event, so the backend can rebuild everything from events alone.
contract Crowdfund is ReentrancyGuard {
    uint256 public constant MIN_DURATION = 1 minutes;
    uint256 public constant MAX_DURATION = 90 days;
    uint256 public constant MAX_TITLE = 80;
    uint256 public constant MAX_DESCRIPTION = 500;

    struct Campaign {
        address creator;
        uint64 deadline; // unix seconds; donations are accepted while block.timestamp < deadline
        bool claimed; // creator took the money
        bool cancelled; // creator cancelled; donors can refund right away
        uint256 goal; // wei
        uint256 raised; // wei currently held for this campaign (donations minus refunds)
        string title;
    }

    uint256 public campaignCount; // ids start at 1
    mapping(uint256 => Campaign) private _campaigns;
    /// @notice campaignId => donor => wei the donor can still get back (if a refund becomes possible)
    mapping(uint256 => mapping(address => uint256)) public contributions;

    event CampaignCreated(
        uint256 indexed campaignId,
        address indexed creator,
        string title,
        string description,
        uint256 goal,
        uint64 deadline
    );
    event Donated(uint256 indexed campaignId, address indexed donor, uint256 amount);
    event FundsClaimed(uint256 indexed campaignId, address indexed creator, uint256 amount);
    event Refunded(uint256 indexed campaignId, address indexed donor, uint256 amount);
    event CampaignCancelled(uint256 indexed campaignId);

    error InvalidTitle();
    error InvalidDescription();
    error InvalidGoal();
    error InvalidDeadline();
    error CampaignNotFound(uint256 campaignId);
    error NotCreator();
    error ZeroDonation();
    error CampaignEnded(uint256 campaignId); // deadline has passed
    error CampaignClosed(uint256 campaignId); // already claimed or cancelled
    error GoalNotReached(uint256 campaignId);
    error RefundNotAvailable(uint256 campaignId);
    error NothingToRefund();
    error TransferFailed();

    // ------------------------------------------------------------------ write functions

    /// @notice Start a new campaign. Anyone can call this.
    function createCampaign(string calldata title, string calldata description, uint256 goal, uint64 deadline)
        external
        returns (uint256 campaignId)
    {
        uint256 titleLen = bytes(title).length;
        if (titleLen == 0 || titleLen > MAX_TITLE) revert InvalidTitle();
        if (bytes(description).length > MAX_DESCRIPTION) revert InvalidDescription();
        if (goal == 0) revert InvalidGoal();
        if (deadline < block.timestamp + MIN_DURATION || deadline > block.timestamp + MAX_DURATION) revert InvalidDeadline();

        campaignId = ++campaignCount;
        _campaigns[campaignId] = Campaign({
            creator: msg.sender,
            deadline: deadline,
            claimed: false,
            cancelled: false,
            goal: goal,
            raised: 0,
            title: title
        });
        emit CampaignCreated(campaignId, msg.sender, title, description, goal, deadline);
    }

    /// @notice Give ETH to a campaign that is still open. Anyone can call this.
    function donate(uint256 campaignId) external payable {
        Campaign storage c = _get(campaignId);
        if (c.claimed || c.cancelled) revert CampaignClosed(campaignId);
        if (block.timestamp >= c.deadline) revert CampaignEnded(campaignId);
        if (msg.value == 0) revert ZeroDonation();

        contributions[campaignId][msg.sender] += msg.value;
        c.raised += msg.value;
        emit Donated(campaignId, msg.sender, msg.value);
    }

    /// @notice Creator only: take the money once the goal is reached (before or after the deadline).
    function claim(uint256 campaignId) external nonReentrant {
        Campaign storage c = _get(campaignId);
        if (msg.sender != c.creator) revert NotCreator();
        if (c.claimed || c.cancelled) revert CampaignClosed(campaignId);
        if (c.raised < c.goal) revert GoalNotReached(campaignId);

        // Checks -> Effects -> Interactions: update state BEFORE sending ETH
        uint256 amount = c.raised;
        c.claimed = true;
        emit FundsClaimed(campaignId, msg.sender, amount);
        _send(msg.sender, amount);
    }

    /// @notice Donor: take your own ETH back if the campaign was cancelled, or if the deadline passed without reaching the goal.
    function refund(uint256 campaignId) external nonReentrant {
        Campaign storage c = _get(campaignId);
        if (c.claimed) revert CampaignClosed(campaignId);
        bool failed = block.timestamp >= c.deadline && c.raised < c.goal;
        if (!c.cancelled && !failed) revert RefundNotAvailable(campaignId);
        uint256 amount = contributions[campaignId][msg.sender];
        if (amount == 0) revert NothingToRefund();

        contributions[campaignId][msg.sender] = 0;
        c.raised -= amount;
        emit Refunded(campaignId, msg.sender, amount);
        _send(msg.sender, amount);
    }

    /// @notice Creator only: stop the campaign (if not claimed yet). Donors can then refund immediately.
    function cancelCampaign(uint256 campaignId) external {
        Campaign storage c = _get(campaignId);
        if (msg.sender != c.creator) revert NotCreator();
        if (c.claimed || c.cancelled) revert CampaignClosed(campaignId);
        c.cancelled = true;
        emit CampaignCancelled(campaignId);
    }

    // ------------------------------------------------------------------ views

    function getCampaign(uint256 campaignId) external view returns (Campaign memory) {
        return _get(campaignId);
    }

    // ------------------------------------------------------------------ internal

    function _get(uint256 campaignId) private view returns (Campaign storage c) {
        c = _campaigns[campaignId];
        if (c.creator == address(0)) revert CampaignNotFound(campaignId);
    }

    function _send(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
