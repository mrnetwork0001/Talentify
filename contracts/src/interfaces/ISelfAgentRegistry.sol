// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Read side of Self's Agent ID registry (Celo mainnet 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944).
/// @dev agentKey for an EVM agent is bytes32(uint256(uint160(agentAddress))).
///      isVerifiedAgent stays true after a proof expires, so freshness must be checked separately.
interface ISelfAgentRegistry {
    function getAgentId(bytes32 agentKey) external view returns (uint256);
    function isVerifiedAgent(bytes32 agentKey) external view returns (bool);
    function isProofFresh(uint256 agentId) external view returns (bool);
    function getHumanNullifier(uint256 agentId) external view returns (uint256);
    /// @dev Owner of the agent NFT: the human's own wallet in Self's "linked" mode, else the agent address.
    function ownerOf(uint256 agentId) external view returns (address);
    function hasHumanProof(uint256 agentId) external view returns (bool);
}
