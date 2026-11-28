// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Exact-output FX swap used by TalentifyRegistry to settle payouts.
/// @dev Production adapter wraps Textile FX (firm RFQ quote passed through `data`).
///      The adapter pulls at most `maxAmountIn` of `tokenIn` from msg.sender and must deliver
///      exactly `amountOut` of `tokenOut` to `recipient`. The registry independently verifies
///      both the recipient's balance delta and its own spend, so a faulty adapter cannot underpay.
interface IFxAdapter {
    function swapExactOut(
        address tokenIn,
        address tokenOut,
        uint256 amountOut,
        uint256 maxAmountIn,
        address recipient,
        bytes calldata data
    ) external returns (uint256 amountIn);
}
