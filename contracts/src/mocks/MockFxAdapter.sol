// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "../interfaces/IERC20.sol";
import {IFxAdapter} from "../interfaces/IFxAdapter.sol";

interface IMintable {
    function mint(address to, uint256 amount) external;
}

/// @notice Local/test stand-in for Textile FX. Quotes exact-output swaps at a fixed rate + fee
///         and mints the output token. Never deploy to mainnet.
contract MockFxAdapter is IFxAdapter {
    /// @dev Units of tokenOut per 1 whole tokenIn, scaled by 1e18 (e.g. 1550e18 cNGN per USDT).
    uint256 public rateWad;
    uint16 public feeBps;
    bool public shortDeliver; // test hook: deliver 1 unit less than asked

    constructor(uint256 rateWad_, uint16 feeBps_) {
        rateWad = rateWad_;
        feeBps = feeBps_;
    }

    function setRate(uint256 rateWad_) external {
        rateWad = rateWad_;
    }

    function setShortDeliver(bool v) external {
        shortDeliver = v;
    }

    function quoteExactOut(address tokenIn, address tokenOut, uint256 amountOut)
        public
        view
        returns (uint256 amountIn, uint256 fee)
    {
        uint256 decIn = IERC20(tokenIn).decimals();
        uint256 decOut = IERC20(tokenOut).decimals();
        uint256 num = amountOut * (10 ** decIn) * 1e18;
        uint256 den = rateWad * (10 ** decOut);
        uint256 base = (num + den - 1) / den;
        fee = (base * feeBps + 9999) / 10000;
        amountIn = base + fee;
    }

    function swapExactOut(
        address tokenIn,
        address tokenOut,
        uint256 amountOut,
        uint256 maxAmountIn,
        address recipient,
        bytes calldata
    ) external returns (uint256 amountIn) {
        (amountIn,) = quoteExactOut(tokenIn, tokenOut, amountOut);
        require(amountIn <= maxAmountIn, "FX: slippage");
        require(IERC20(tokenIn).transferFrom(msg.sender, address(this), amountIn), "FX: pull");
        IMintable(tokenOut).mint(recipient, shortDeliver ? amountOut - 1 : amountOut);
    }
}
