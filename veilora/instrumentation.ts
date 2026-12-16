/* Next.js instrumentation: starts the periodic BSC testnet indexer in live mode. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PUBLIC_VEILORA_MODE !== "live") return;
  if (process.env.VEILORA_INDEXER_ENABLED === "0") return;

  const g = globalThis as typeof globalThis & { __veiloraIndexerStarted?: boolean };
  if (g.__veiloraIndexerStarted) return;
  g.__veiloraIndexerStarted = true;

  // Dynamic imports: instrumentation runs in both node and edge runtimes; node:sqlite cannot load in edge, so these node-only modules load only under the NEXT_RUNTIME guard above.
  const { safeSyncIndexer } = await import("./lib/server/indexer");
  const { dispatchSafely } = await import("./lib/server/webhooks");
  const tick = async () => {
    await safeSyncIndexer();
    await dispatchSafely();
  };
  setInterval(() => {
    void tick();
  }, 15_000);
  void tick();
}
