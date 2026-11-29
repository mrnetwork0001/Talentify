// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Local stand-ins for the ERC-8004 Identity and Reputation registries, with the same
///         function signatures as Celo mainnet's 0x8004A169… and 0x8004BAa1…. Local demos only.
contract MockErc8004Identity {
    uint256 public nextId = 1;
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => string) public tokenURI;

    event Registered(uint256 indexed agentId, string agentURI, address indexed owner);

    function register(string calldata agentURI) external returns (uint256 agentId) {
        agentId = nextId++;
        ownerOf[agentId] = msg.sender;
        tokenURI[agentId] = agentURI;
        emit Registered(agentId, agentURI, msg.sender);
    }
}

contract MockErc8004Reputation {
    MockErc8004Identity public immutable identity;

    struct Summary {
        uint64 count;
        int256 total;
    }

    mapping(uint256 => Summary) internal _summary;
    mapping(uint256 => address[]) internal _clients;
    mapping(uint256 => mapping(address => bool)) internal _isClient;

    event NewFeedback(
        uint256 indexed agentId,
        address indexed clientAddress,
        int128 value,
        uint8 valueDecimals,
        string tag1,
        string tag2,
        string endpoint,
        string feedbackURI,
        bytes32 feedbackHash
    );

    constructor(MockErc8004Identity identity_) {
        identity = identity_;
    }

    function giveFeedback(
        uint256 agentId,
        int128 value,
        uint8 valueDecimals,
        string calldata tag1,
        string calldata tag2,
        string calldata endpoint,
        string calldata feedbackURI,
        bytes32 feedbackHash
    ) external {
        require(identity.ownerOf(agentId) != address(0), "unknown agent");
        require(identity.ownerOf(agentId) != msg.sender, "Self-feedback not allowed");
        _summary[agentId].count += 1;
        _summary[agentId].total += value;
        if (!_isClient[agentId][msg.sender]) {
            _isClient[agentId][msg.sender] = true;
            _clients[agentId].push(msg.sender);
        }
        emit NewFeedback(agentId, msg.sender, value, valueDecimals, tag1, tag2, endpoint, feedbackURI, feedbackHash);
    }

    function getClients(uint256 agentId) external view returns (address[] memory) {
        return _clients[agentId];
    }

    /// @notice Same signature as the mainnet Reputation Registry. Tags are ignored here.
    function getSummary(uint256 agentId, address[] calldata, string calldata, string calldata)
        external
        view
        returns (uint64 count, int128 value, uint8 valueDecimals)
    {
        Summary memory s = _summary[agentId];
        count = s.count;
        value = s.count == 0 ? int128(0) : int128(s.total / int256(uint256(s.count)));
        valueDecimals = 0;
    }

    function feedbackCount(uint256 agentId) external view returns (uint64) {
        return _summary[agentId].count;
    }
}
