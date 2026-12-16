import { NextResponse } from "next/server";
import { APP_MODE, DEPLOYED } from "@/lib/mode";
import { DEPLOYMENT } from "@/lib/chain/deployment";
import { getState } from "@/lib/server/repo";
import { getChainClient } from "@/lib/server/chain";

export async function GET() {
  const contractsConfigured = Object.values(DEPLOYMENT.contracts).filter((a) => typeof a === "string" && a.length > 0).length;
  let rpc: { ok: boolean; chainId?: number; blockNumber?: string; error?: string } = { ok: false, error: "skipped (undeployed)" };
  if (DEPLOYED) {
    try {
      const client = getChainClient();
      const chainId = await Promise.race([client.getChainId(), new Promise<number>((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000))]);
      const blockNumber = await Promise.race([client.getBlockNumber(), new Promise<bigint>((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000))]);
      rpc = { ok: true, chainId, blockNumber: blockNumber.toString() };
    } catch (err) {
      rpc = { ok: false, error: String((err as Error)?.message ?? err) };
    }
  }
  const data = {
    ok: true,
    mode: APP_MODE,
    deployment: { status: DEPLOYMENT.status, chainId: DEPLOYMENT.chainId, contractsConfigured },
    db: "ok",
    rpc,
    lastIndexedBlock: getState("last_block") ?? "0",
  };
  return NextResponse.json({ ...data, data, sim: false }, { status: 200 });
}
