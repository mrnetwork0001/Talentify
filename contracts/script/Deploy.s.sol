// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TalentifyRegistry} from "../src/TalentifyRegistry.sol";
import {ISelfAgentRegistry} from "../src/interfaces/ISelfAgentRegistry.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockTextileReactor} from "../src/mocks/MockTextileReactor.sol";
import {MockSelfAgentRegistry} from "../src/mocks/MockSelfAgentRegistry.sol";
import {MockAgentWalletFactory} from "../src/mocks/MockAgentWallet.sol";
import {MockErc8004Identity, MockErc8004Reputation} from "../src/mocks/MockErc8004.sol";

/// @notice Deploys TalentifyRegistry and writes deployments/<chainId>.json.
///
/// Local (anvil, chain 31337): also deploys stand-ins with the same interfaces as the real services —
///   USD₮ + six corridor stablecoins, a Textile-style reactor, Self Agent ID registry, ERC-8004 identity
///   and reputation registries, and an agentic-wallet factory. Uses anvil's public dev keys.
///
/// Celo mainnet (42220): real addresses. Env: DEPLOYER_PRIVATE_KEY, optional AGENT_ADDRESS (verifier),
///   HUMAN_WEEKLY_CAP_USDT (6-dec units), ATTRIBUTION_TAG.
contract Deploy is Script {
    uint256 constant ANVIL_DEPLOYER = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 constant ANVIL_AGENT = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;

    // Celo mainnet
    address constant USDT = 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e;
    address constant CNGN = 0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f;
    address constant IDRX = 0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22;
    address constant WARS = 0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D;
    address constant WBRL = 0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0;
    address constant WMXN = 0x337E7456B420bD3481e7FA61fA9850343d610d34;
    address constant WCOP = 0x8a1D45e102e886510e891d2Ec656a708991e2D76;
    address constant TEXTILE_REACTOR = 0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3;
    address constant SELF_REGISTRY = 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944;
    address constant ERC8004_IDENTITY = 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432;
    address constant ERC8004_REPUTATION = 0x8004BAa17C55a88189AE136b182e5fdA19dE9b63;

    struct Addrs {
        address usdt;
        address cngn;
        address idrx;
        address wars;
        address wbrl;
        address wmxn;
        address wcop;
        address reactor;
        address selfRegistry;
        address identity;
        address reputation;
        address walletFactory;
    }

    function run() external {
        bool local = block.chainid == 31337;
        string memory tagStr = vm.envOr("ATTRIBUTION_TAG", string("celo_talentify"));
        uint256 deployerKey = local ? ANVIL_DEPLOYER : vm.envUint("DEPLOYER_PRIVATE_KEY");
        address agent = local ? vm.addr(ANVIL_AGENT) : vm.envOr("AGENT_ADDRESS", address(0));

        vm.startBroadcast(deployerKey);
        Addrs memory a = local ? _localStack() : _mainnet();

        address[] memory payoutTokens = new address[](6);
        payoutTokens[0] = a.cngn;
        payoutTokens[1] = a.idrx;
        payoutTokens[2] = a.wars;
        payoutTokens[3] = a.wbrl;
        payoutTokens[4] = a.wmxn;
        payoutTokens[5] = a.wcop;
        TalentifyRegistry reg =
            new TalentifyRegistry(payoutTokens, ISelfAgentRegistry(a.selfRegistry), bytes32(bytes(tagStr)));
        if (agent != address(0)) reg.setVerifier(agent, true);
        reg.setHumanWeeklyCap(vm.envOr("HUMAN_WEEKLY_CAP_USDT", uint256(local ? 500e6 : 0)));
        vm.stopBroadcast();

        _write(reg, a, agent, tagStr);
        console2.log("TalentifyRegistry", address(reg));
    }

    function _mainnet() internal pure returns (Addrs memory) {
        return Addrs(USDT, CNGN, IDRX, WARS, WBRL, WMXN, WCOP, TEXTILE_REACTOR, SELF_REGISTRY, ERC8004_IDENTITY, ERC8004_REPUTATION, address(0));
    }

    function _localStack() internal returns (Addrs memory a) {
        a.usdt = address(new MockERC20("Tether USD (local)", "USDT", 6));
        a.cngn = address(new MockERC20("cNGN (local)", "cNGN", 6));
        a.idrx = address(new MockERC20("IDRX (local)", "IDRX", 2));
        a.wars = address(new MockERC20("Peso Argentino (local)", "wARS", 18));
        a.wbrl = address(new MockERC20("Real Brasileno (local)", "wBRL", 18));
        a.wmxn = address(new MockERC20("Peso Mexicano (local)", "wMXN", 18));
        a.wcop = address(new MockERC20("Peso Colombiano (local)", "wCOP", 18));

        MockTextileReactor reactor = new MockTextileReactor();
        reactor.setRate(a.cngn, 1442e18);
        reactor.setRate(a.idrx, 16_450e18);
        reactor.setRate(a.wars, 1_185e18);
        reactor.setRate(a.wbrl, 5.42e18);
        reactor.setRate(a.wmxn, 18.35e18);
        reactor.setRate(a.wcop, 4_120e18);
        a.reactor = address(reactor);

        a.selfRegistry = address(new MockSelfAgentRegistry());
        MockErc8004Identity identity = new MockErc8004Identity();
        a.identity = address(identity);
        a.reputation = address(new MockErc8004Reputation(identity));
        a.walletFactory = address(new MockAgentWalletFactory());
    }

    function _write(TalentifyRegistry reg, Addrs memory a, address agent, string memory tagStr) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "registry", address(reg));
        vm.serializeAddress(k, "usdt", a.usdt);
        vm.serializeAddress(k, "cngn", a.cngn);
        vm.serializeAddress(k, "idrx", a.idrx);
        vm.serializeAddress(k, "wars", a.wars);
        vm.serializeAddress(k, "wbrl", a.wbrl);
        vm.serializeAddress(k, "wmxn", a.wmxn);
        vm.serializeAddress(k, "wcop", a.wcop);
        vm.serializeAddress(k, "textileReactor", a.reactor);
        vm.serializeAddress(k, "selfRegistry", a.selfRegistry);
        vm.serializeAddress(k, "erc8004Identity", a.identity);
        vm.serializeAddress(k, "erc8004Reputation", a.reputation);
        vm.serializeAddress(k, "walletFactory", a.walletFactory);
        vm.serializeAddress(k, "agent", agent);
        vm.serializeString(k, "attributionTag", tagStr);
        string memory json = vm.serializeUint(k, "deployedAtBlock", block.number);
        vm.writeJson(json, string.concat("./deployments/", vm.toString(block.chainid), ".json"));
    }
}
