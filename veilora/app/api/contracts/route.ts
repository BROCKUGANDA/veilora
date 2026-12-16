import { NextResponse } from "next/server";
import { readFile, readdir } from "fs/promises";
import path from "path";
import { DEPLOYMENT } from "@/lib/chain/deployment";

/* Serves the fhEVM contract sources for the in-app Contract Explorer.
   Files are read from disk at request time so the explorer always shows the
   real sources and Hardhat tests — no duplicated snippets. */

const WANTED = [
  "README.md",
  "hardhat.config.ts",
  "package.json",
  "contracts/VeilOrganizationRegistry.sol",
  "contracts/VeilPolicyEngine.sol",
  "contracts/VeilConfidentialToken.sol",
  "contracts/VeilConfidentialTreasury.sol",
  "contracts/VeilPayrollManager.sol",
  "contracts/VeilGrantManager.sol",
  "contracts/VeilProcurementManager.sol",
  "contracts/VeilApprovalManager.sol",
  "contracts/VeilAuditRegistry.sol",
  "contracts/VeilPolicyGuard.sol",
  "scripts/export-abis.ts",
  "scripts/write-deployment.ts",
  "test/payroll.test.ts",
  "deployments/bscTestnet.json",
];

export async function GET() {
  try {
    const base = path.join(process.cwd(), "contracts");
    const files: { path: string; content: string; size: number }[] = [];
    for (const rel of WANTED) {
      try {
        const content = await readFile(path.join(base, rel), "utf8");
        files.push({ path: `contracts/${rel}`, content, size: Buffer.byteLength(content) });
      } catch {
        /* file missing - skip; explorer marks unavailable entries */
      }
    }
    let extra: string[] = [];
    try { extra = await readdir(path.join(base, "contracts")); } catch { /* ignore */ }
    return NextResponse.json({
      simulated: false,
      notice: `Hardhat 3 + Zama FHEVM v0.14 sources (compiled & tested in contracts/). Deployment status: ${DEPLOYMENT.status}; RUNTIME behavior in sandbox mode is simulated, while /live executes real transactions when deployed.`,
      files,
      extraSol: extra,
    });
  } catch {
    return NextResponse.json({ error: "contracts directory unavailable", files: [] }, { status: 404 });
  }
}
