import { NextResponse } from "next/server";
import { APP_MODE, DEPLOYED } from "@/lib/mode";
import { DEPLOYMENT } from "@/lib/chain/deployment";
import { getState } from "@/lib/server/repo";
import { getChainClient } from "@/lib/server/chain";
import { checkDbIntegrity } from "@/lib/server/db";

export async function GET() {
  const contractsConfigured = Object.values(DEPLOYMENT.contracts).filter((a) => typeof a === "string" && a.length > 0).length;
  let rpc: { ok: boolean; chainId?: number; blockNumber?: string; error?: string } = { ok: false, error: "skipped (undeployed)" };
  if (DEPLOYED) {
    try {
      const client = getChainClient();
      const chainId = await Promise.race([client.getChainId(), new Promise<number>((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000))]);
      const blockNumber = await Promise.race([client.getBlockNumber(), new Promise<bigint>((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000))]);
      rpc = { ok: true, chainId, blockNumber: blockNumber.toString() };
    } catch (err) {
      rpc = { ok: false, error: String((err as Error)?.message ?? err) };
    }
  }
  let dbIntegrity = "unknown";
  try {
    dbIntegrity = checkDbIntegrity();
  } catch (err) {
    dbIntegrity = `error: ${String((err as Error)?.message ?? err)}`;
  }
  const lastIndexedBlock = getState("last_block") ?? "0";
  const rpcBlock = rpc.blockNumber ? Number(rpc.blockNumber) : null;
  const indexed = Number(lastIndexedBlock);
  const indexerLagBlocks = rpcBlock !== null && Number.isFinite(indexed) ? Math.max(rpcBlock - indexed, 0) : null;
  const data = {
    ok: dbIntegrity === "ok",
    mode: APP_MODE,
    deployment: { status: DEPLOYMENT.status, chainId: DEPLOYMENT.chainId, contractsConfigured },
    db: { status: dbIntegrity === "ok" ? "ok" : "degraded", integrity: dbIntegrity },
    rpc,
    lastIndexedBlock,
    indexerLagBlocks,
  };
  return NextResponse.json({ ...data, data, sim: false }, { status: 200 });
}
