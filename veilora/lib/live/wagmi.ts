"use client";
/* wagmi configuration for VEILORA live mode — BNB Smart Chain testnet (chainId 97). */
import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { bscTestnet } from "viem/chains";
import { PUBLIC_RPC_URL } from "@/lib/chain/deployment";

export const wagmiConfig = createConfig({
  chains: [bscTestnet],
  connectors: [injected({ shimDisconnect: true })],
  transports: {
    [bscTestnet.id]: http(PUBLIC_RPC_URL),
  },
  ssr: true,
});

export const TARGET_CHAIN_ID = bscTestnet.id;
