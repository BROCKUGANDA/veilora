import { HardhatUserConfig } from "hardhat/config";
import "@fhevm/hardhat-plugin";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";

/* VEILORA fhEVM scaffold toolchain config.
   SCAFFOLD NOTICE: network entries below are configuration placeholders. This
   sandbox never compiles or deploys these contracts. Fill .env from
   .env.example on a machine with the Zama fhEVM toolchain installed. */
dotenv.config();

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    /* Zama public devnet (fhEVM coprocessor). */
    zama: {
      url: process.env.ZAMA_RPC_URL ?? "",
      accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [],
      /* Coprocessor / ACL / gateway addresses come from the chain's official
         deployment sheet — never invent them. */
      fhevmEnvironment: {
        aclContractAddress: process.env.ACL_ADDRESS ?? "",
        fhevmContractAddress: process.env.FHEVM_ADDRESS ?? "",
        kmsVerifierAddress: process.env.KMS_ADDRESS ?? "",
        gatewayContractAddress: process.env.GATEWAY_ADDRESS ?? "",
      },
    },
    /* Production target: BNB Smart Chain testnet with fhEVM coprocessor. */
    bnbTestnet: {
      url: process.env.BNB_TESTNET_RPC_URL ?? "https://data-seed-prebsc-1-s1.binance.org:8545/",
      chainId: 97,
      accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [],
      fhevmEnvironment: {
        aclContractAddress: process.env.ACL_ADDRESS ?? "",
        fhevmContractAddress: process.env.FHEVM_ADDRESS ?? "",
        kmsVerifierAddress: process.env.KMS_ADDRESS ?? "",
        gatewayContractAddress: process.env.GATEWAY_ADDRESS ?? "",
      },
    },
  },
};

export default config;
