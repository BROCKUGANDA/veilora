"use client";
/* Live-mode providers: wagmi + react-query + SIWE session context backed by the server cookie session. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider, useAccount, useChainId, useConnect, useDisconnect, useSignMessage, useSwitchChain } from "wagmi";
import { wagmiConfig, TARGET_CHAIN_ID } from "./wagmi";
import { liveApi, type OrgSummary, type SessionResponse } from "./api";

interface LiveAuthValue {
  hydrated: boolean;
  address: `0x${string}` | undefined;
  isConnected: boolean;
  chainId: number;
  isCorrectChain: boolean;
  session: SessionResponse | null;
  activeOrg: OrgSummary | null;
  busy: boolean;
  error: string | null;
  clearError: () => void;
  connectWallet: () => Promise<void>;
  disconnectWallet: () => void;
  switchChain: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
  selectOrg: (orgId: string) => Promise<void>;
}

const LiveAuthCtx = createContext<LiveAuthValue | null>(null);

export function useLiveAuth(): LiveAuthValue {
  const ctx = useContext(LiveAuthCtx);
  if (!ctx) throw new Error("useLiveAuth outside LiveProviders");
  return ctx;
}

function emptySession(): SessionResponse {
  return { wallet: null, organizations: [], activeOrgId: null };
}

function LiveAuthProvider({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connectors, connectAsync } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();

  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshSession = useCallback(async () => {
    try {
      const res = await liveApi<SessionResponse>("/api/auth/session");
      setSession(res);
    } catch (e) {
      setSession(emptySession());
      setError(e instanceof Error ? e.message : "Failed to load session");
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await liveApi<SessionResponse>("/api/auth/session");
        if (alive) setSession(res);
      } catch {
        if (alive) setSession(emptySession());
      } finally {
        if (alive) setHydrated(true);
      }
    })();
    return () => { alive = false; };
  }, []);

  const connectWallet = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const connector = connectors.find((c) => c.type === "injected") ?? connectors[0];
      if (!connector) throw new Error("No injected EVM wallet detected. Install MetaMask or a compatible wallet.");
      await connectAsync({ connector });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wallet connection failed");
    } finally {
      setBusy(false);
    }
  }, [connectors, connectAsync]);

  const disconnectWallet = useCallback(() => {
    disconnect();
  }, [disconnect]);

  const switchChain = useCallback(async () => {
    setError(null);
    try {
      await switchChainAsync({ chainId: TARGET_CHAIN_ID });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network switch failed");
    }
  }, [switchChainAsync]);

  const signIn = useCallback(async () => {
    setError(null);
    if (!address) { setError("Connect a wallet first."); return; }
    setBusy(true);
    try {
      if (chainId !== TARGET_CHAIN_ID) {
        await switchChainAsync({ chainId: TARGET_CHAIN_ID });
      }
      const nonce = await liveApi<{ nonce: string; message: string; expiresAt: string }>(
        `/api/auth/nonce?address=${encodeURIComponent(address)}`,
      );
      const signature = await signMessageAsync({ account: address, message: nonce.message });
      const verified = await liveApi<SessionResponse & { expiresAt: string }>("/api/auth/verify", {
        json: { message: nonce.message, signature },
      });
      setSession({ wallet: verified.wallet, organizations: verified.organizations, activeOrgId: verified.activeOrgId });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }, [address, chainId, switchChainAsync, signMessageAsync]);

  const signOut = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      await liveApi("/api/auth/session", { method: "DELETE" });
    } catch {
      /* session already gone */
    } finally {
      setSession(emptySession());
      setBusy(false);
    }
  }, []);

  const selectOrg = useCallback(async (orgId: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await liveApi<{ activeOrgId: string; organizations: OrgSummary[] }>(`/api/v1/organizations/${encodeURIComponent(orgId)}/select`, { method: "POST" });
      setSession((prev) => ({ wallet: prev?.wallet ?? address ?? null, organizations: res.organizations, activeOrgId: res.activeOrgId }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Organization switch failed");
    } finally {
      setBusy(false);
    }
  }, [address]);

  const activeOrg = useMemo(
    () => session?.organizations.find((o) => o.id === session.activeOrgId) ?? null,
    [session],
  );

  const value = useMemo<LiveAuthValue>(() => ({
    hydrated,
    address,
    isConnected: Boolean(isConnected && address),
    chainId,
    isCorrectChain: chainId === TARGET_CHAIN_ID,
    session,
    activeOrg,
    busy,
    error,
    clearError: () => setError(null),
    connectWallet,
    disconnectWallet,
    switchChain,
    signIn,
    signOut,
    refreshSession,
    selectOrg,
  }), [hydrated, address, isConnected, chainId, session, activeOrg, busy, error, connectWallet, disconnectWallet, switchChain, signIn, signOut, refreshSession, selectOrg]);

  return <LiveAuthCtx.Provider value={value}>{children}</LiveAuthCtx.Provider>;
}

export function LiveProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <LiveAuthProvider>{children}</LiveAuthProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
