// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISelfAgentRegistry} from "../interfaces/ISelfAgentRegistry.sol";

/// @notice Local stand-in for Self's Agent ID registry: agents with a human nullifier and an expiring proof.
///         Open registration — local demos only. Mainnet: 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944.
contract MockSelfAgentRegistry is ISelfAgentRegistry {
    struct Agent {
        uint256 nullifier;
        uint64 proofExpiresAt;
    }

    uint256 public nextId = 1;
    mapping(bytes32 => uint256) internal _idOf;
    mapping(uint256 => Agent) internal _agents;

    event AgentRegistered(uint256 indexed agentId, address indexed agent, uint256 nullifier, uint64 proofExpiresAt);

    function registerAgent(address agent, uint256 nullifier, uint64 proofExpiresAt) external returns (uint256 id) {
        bytes32 key = bytes32(uint256(uint160(agent)));
        id = _idOf[key];
        if (id == 0) {
            id = nextId++;
            _idOf[key] = id;
        }
        _agents[id] = Agent(nullifier, proofExpiresAt);
        emit AgentRegistered(id, agent, nullifier, proofExpiresAt);
    }

    function expireProof(uint256 agentId) external {
        _agents[agentId].proofExpiresAt = uint64(block.timestamp);
    }

    function getAgentId(bytes32 agentKey) external view returns (uint256) {
        return _idOf[agentKey];
    }

    function isVerifiedAgent(bytes32 agentKey) external view returns (bool) {
        return _idOf[agentKey] != 0;
    }

    function isProofFresh(uint256 agentId) external view returns (bool) {
        return _agents[agentId].proofExpiresAt > block.timestamp;
    }

    function getHumanNullifier(uint256 agentId) external view returns (uint256) {
        return _agents[agentId].nullifier;
    }

    function proofExpiresAt(uint256 agentId) external view returns (uint256) {
        return _agents[agentId].proofExpiresAt;
    }
}
