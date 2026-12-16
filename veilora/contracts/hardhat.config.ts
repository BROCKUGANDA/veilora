import fhevmPlugin from "@fhevm/hardhat-plugin-v3";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";
import { loadEnv } from "./scripts/utils.ts";

// Hardhat 3 does not read .env automatically; load contracts/.env for
// configVariable("BSC_TESTNET_RPC_URL" | "BSC_TESTNET_PRIVATE_KEY").
loadEnv();

const soliditySettings = {
  optimizer: { enabled: true, runs: 200 },
  viaIR: true,
  evmVersion: "cancun",
} as const;

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin],
  solidity: {
    profiles: {
      default: { version: "0.8.27", settings: soliditySettings },
      production: { version: "0.8.27", settings: soliditySettings },
    },
  },
  networks: {
    hardhatMainnet: { type: "edr-simulated", chainType: "l1" },
    localhost: {
      type: "http",
      chainType: "l1",
      chainId: 31337,
      url: "http://127.0.0.1:8545",
    },
    bscTestnet: {
      type: "http",
      chainType: "l1",
      chainId: 97,
      url: configVariable("BSC_TESTNET_RPC_URL"),
      accounts: [configVariable("BSC_TESTNET_PRIVATE_KEY")],
    },
  },
});
