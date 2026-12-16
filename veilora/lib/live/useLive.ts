"use client";
/* Unified live-mode hook: SIWE session, wagmi clients, Zama SDK encryption/decryption and viem writes. */
import { useCallback, useRef } from "react";
import { usePublicClient, useWalletClient } from "wagmi";
import { bscTestnet } from "viem/chains";
import type { Abi, PublicClient, WalletClient } from "viem";
import type { ZamaSDK } from "@zama-fhe/sdk";
import { abiOf, type ContractAbiName } from "@/lib/chain/abis";
import { DEPLOYMENT } from "@/lib/chain/deployment";
import { IS_LIVE } from "@/lib/mode";
import { useLiveAuth } from "./LiveAuth";
import { TARGET_CHAIN_ID } from "./wagmi";
import { contractAddress, isValidAddress } from "./chain";
import { createZamaSdk, encryptInputs, type FheEncryptType } from "./zama";

type LooseWallet = { writeContract: (args: Record<string, unknown>) => Promise<`0x${string}`> };

export function useLive() {
  const auth = useLiveAuth();
  const publicClient = usePublicClient({ chainId: TARGET_CHAIN_ID });
  const { data: walletClient } = useWalletClient();

  const sdkRef = useRef<{ key: string; sdk: ZamaSDK } | null>(null);

  const getSdk = useCallback((): ZamaSDK => {
    if (!publicClient || !walletClient || !auth.address) {
      throw new Error("Connect your wallet on BNB Smart Chain testnet first.");
    }
    const key = `${auth.address.toLowerCase()}:${publicClient.chain?.id ?? "?"}`;
    if (!sdkRef.current || sdkRef.current.key !== key) {
      sdkRef.current = {
        key,
        sdk: createZamaSdk(publicClient as unknown as PublicClient, walletClient as unknown as WalletClient),
      };
    }
    return sdkRef.current.sdk;
  }, [publicClient, walletClient, auth.address]);

  const writeContract = useCallback(async (contract: ContractAbiName, functionName: string, args: unknown[] = []): Promise<`0x${string}`> => {
    if (!walletClient || !publicClient || !auth.address) throw new Error("Connect your wallet first.");
    if (auth.chainId !== TARGET_CHAIN_ID) throw new Error("Switch your wallet to BNB Smart Chain testnet (chainId 97).");
    if (!DEPLOYMENT.status || DEPLOYMENT.status !== "deployed") throw new Error("Contracts are not deployed — update contracts/deployments/bscTestnet.json.");
    const address = contractAddress(contract);
    const hash = await (walletClient as unknown as LooseWallet).writeContract({
      address,
      abi: abiOf(contract) as unknown as Abi,
      functionName,
      args,
      account: auth.address,
      chain: bscTestnet,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("Transaction reverted on-chain.");
    return hash;
  }, [walletClient, publicClient, auth.address, auth.chainId]);

  const readContract = useCallback(async <T,>(contract: ContractAbiName, functionName: string, args: unknown[] = []): Promise<T> => {
    if (!publicClient) throw new Error("Public RPC client is not ready.");
    if (!DEPLOYMENT.status || DEPLOYMENT.status !== "deployed") throw new Error("Contracts are not deployed.");
    return (await publicClient.readContract({
      address: contractAddress(contract),
      abi: abiOf(contract) as unknown as Abi,
      functionName,
      args,
    } as never)) as T;
  }, [publicClient]);

  const encrypt = useCallback(async (
    contract: ContractAbiName,
    values: { type: FheEncryptType; value: bigint | boolean }[],
  ): Promise<{ encryptedValues: readonly `0x${string}`[]; inputProof: `0x${string}` }> => {
    if (!auth.address) throw new Error("Connect your wallet first.");
    return encryptInputs(getSdk(), contractAddress(contract), auth.address, values);
  }, [getSdk, auth.address]);

  const decryptPublic = useCallback(async (handles: `0x${string}`[]) => {
    return getSdk().decryption.decryptPublicValues(handles);
  }, [getSdk]);

  const decryptUser = useCallback(async (entries: { encryptedValue: `0x${string}`; contractAddress: `0x${string}` }[]) => {
    return getSdk().decryption.decryptValues(entries);
  }, [getSdk]);

  const walletMatchesSession = Boolean(
    auth.address && auth.session?.wallet && auth.address.toLowerCase() === auth.session.wallet.toLowerCase(),
  );
  const canTransact = IS_LIVE && auth.isConnected && walletMatchesSession && auth.isCorrectChain && Boolean(auth.activeOrg);

  return {
    ...auth,
    publicClient,
    walletClient,
    writeContract,
    readContract,
    encrypt,
    decryptPublic,
    decryptUser,
    walletMatchesSession,
    canTransact,
    deployed: DEPLOYMENT.status === "deployed",
    live: IS_LIVE,
    contractAddress,
    isValidAddress,
  };
}

export type LiveContext = ReturnType<typeof useLive>;
