// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "../interfaces/IERC20.sol";

interface IMintable {
    function mint(address to, uint256 amount) external;
}

/// @notice Local stand-in for Textile FX's LimitOrderReactor. A quoted order is bound to its taker:
///         only the taker can fill it, before its deadline, once. Filling pulls `sellAmount` from the
///         taker and delivers `buyAmount` to the taker (minted here, standing in for the maker).
///         Never deploy to mainnet — the real reactor is 0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3.
contract MockTextileReactor {
    struct Order {
        address taker;
        address sellToken;
        address buyToken;
        uint256 sellAmount;
        uint256 buyAmount;
        uint256 deadline;
        bytes32 nonce;
    }

    /// @dev buyToken units per 1 whole USD₮, 1e18-scaled — the "maker" price the local RFQ quotes from.
    mapping(address => uint256) public rateWad;
    uint16 public constant FEE_BPS = 2;
    mapping(bytes32 => bool) public filled;

    event Fill(bytes32 indexed nonce, address indexed taker, address sellToken, address buyToken, uint256 sellAmount, uint256 buyAmount);

    function setRate(address buyToken, uint256 rate) external {
        rateWad[buyToken] = rate;
    }

    function fill(Order calldata o) external {
        require(msg.sender == o.taker, "reactor: not taker");
        require(block.timestamp <= o.deadline, "reactor: expired");
        require(!filled[o.nonce], "reactor: filled");
        filled[o.nonce] = true;
        require(IERC20(o.sellToken).transferFrom(msg.sender, address(this), o.sellAmount), "reactor: pull");
        IMintable(o.buyToken).mint(msg.sender, o.buyAmount);
        emit Fill(o.nonce, msg.sender, o.sellToken, o.buyToken, o.sellAmount, o.buyAmount);
    }
}
