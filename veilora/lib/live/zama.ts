"use client";
/* Zama Protocol SDK v3 client factory for BNB Smart Chain testnet (bscTestnet FHE preset). */
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet as bscFhe } from "@zama-fhe/sdk/chains";
import type { PublicClient, WalletClient } from "viem";

export type FheEncryptType = "euint64" | "euint32" | "euint16" | "euint8" | "ebool" | "eaddress";

export function createZamaSdk(publicClient: PublicClient, walletClient: WalletClient): ZamaSDK {
  const config = createConfig({
    chains: [bscFhe],
    publicClient,
    walletClient,
    relayers: { [bscFhe.id]: web({ offloadEncrypt: "auto" }) },
  });
  return new ZamaSDK(config);
}

export async function encryptInputs(
  sdk: ZamaSDK,
  contractAddress: `0x${string}`,
  userAddress: `0x${string}`,
  values: { type: FheEncryptType; value: bigint | boolean }[],
): Promise<{ encryptedValues: readonly `0x${string}`[]; inputProof: `0x${string}` }> {
  const result = await sdk.encrypt({
    values: values as unknown as Parameters<ZamaSDK["encrypt"]>[0]["values"],
    contractAddress,
    userAddress,
  });
  return { encryptedValues: result.encryptedValues, inputProof: result.inputProof };
}
