// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TalentifyRegistry} from "../src/TalentifyRegistry.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockFxAdapter} from "../src/mocks/MockFxAdapter.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";
import {IFxAdapter} from "../src/interfaces/IFxAdapter.sol";

/// @notice Deploys TalentifyRegistry and writes deployments/<chainId>.json.
///
/// Local (anvil, chain 31337): deploys mock USDT/cNGN/FX using anvil's well-known dev keys.
///   Demo data is seeded afterwards by the agent (`pnpm seed`). Run: forge script script/Deploy.s.sol --rpc-url local --broadcast
///
/// Celo / Celo Sepolia: requires env
///   DEPLOYER_PRIVATE_KEY, USDT_ADDRESS, CNGN_ADDRESS, FX_ADAPTER_ADDRESS
///   optional AGENT_ADDRESS (granted verifier role), ATTRIBUTION_TAG (default celo_talentify_v1)
contract Deploy is Script {
    // anvil default dev keys — public, local only
    uint256 constant ANVIL_DEPLOYER = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 constant ANVIL_AGENT = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;

    function run() external {
        bool local = block.chainid == 31337;
        bytes32 tag = bytes32(bytes(vm.envOr("ATTRIBUTION_TAG", string("celo_talentify_v1"))));

        uint256 deployerKey = local ? ANVIL_DEPLOYER : vm.envUint("DEPLOYER_PRIVATE_KEY");
        address agent = local ? vm.addr(ANVIL_AGENT) : vm.envOr("AGENT_ADDRESS", address(0));

        address usdt;
        address cngn;
        address fx;

        vm.startBroadcast(deployerKey);
        if (local) {
            usdt = address(new MockERC20("Tether USD (mock)", "USDT", 6));
            cngn = address(new MockERC20("cNGN (mock)", "cNGN", 6));
            fx = address(new MockFxAdapter(1550e18, 2)); // 1 USDT = 1,550 cNGN, 0.02% fee
        } else {
            usdt = vm.envAddress("USDT_ADDRESS");
            cngn = vm.envAddress("CNGN_ADDRESS");
            fx = vm.envAddress("FX_ADAPTER_ADDRESS");
        }
        TalentifyRegistry reg = new TalentifyRegistry(IERC20(usdt), IERC20(cngn), IFxAdapter(fx), tag);
        if (agent != address(0)) reg.setVerifier(agent, true);
        vm.stopBroadcast();

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "registry", address(reg));
        vm.serializeAddress(k, "usdt", usdt);
        vm.serializeAddress(k, "cngn", cngn);
        vm.serializeAddress(k, "fxAdapter", fx);
        vm.serializeAddress(k, "agent", agent);
        vm.serializeString(k, "attributionTag", vm.envOr("ATTRIBUTION_TAG", string("celo_talentify_v1")));
        string memory json = vm.serializeUint(k, "deployedAtBlock", block.number);
        vm.writeJson(json, string.concat("./deployments/", vm.toString(block.chainid), ".json"));

        console2.log("TalentifyRegistry", address(reg));
    }
}
