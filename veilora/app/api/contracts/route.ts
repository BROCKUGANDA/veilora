import { NextResponse } from "next/server";
import { readFile, readdir } from "fs/promises";
import path from "path";

/* Serves the fhEVM contract scaffold sources for the in-app Contract Explorer.
   Files are read from disk at request time (dev sandbox only) so the explorer
   always shows the real scaffold content — no duplicated snippets. */

export async function GET() {
  try {
    const base = path.join(process.cwd(), "contracts");
    const wanted = [
      "README.md",
      "hardhat.config.ts",
      "package.json",
      "contracts/MockConfidentialERC20.sol",
      "contracts/ConfidentialTreasuryVault.sol",
      "contracts/ConfidentialPayrollSettlement.sol",
      "contracts/SealedBidProcurement.sol",
      "contracts/VeilPolicyGuard.sol",
      "scripts/deploy.ts",
      "test/ConfidentialTreasuryVault.test.ts",
    ];
    const files: { path: string; content: string; size: number }[] = [];
    for (const rel of wanted) {
      try {
        const content = await readFile(path.join(base, rel), "utf8");
        files.push({ path: `contracts/${rel}`, content, size: Buffer.byteLength(content) });
      } catch {
        /* file missing — skip; explorer marks unavailable entries */
      }
    }
    let extra: string[] = [];
    try { extra = await readdir(path.join(base, "contracts")); } catch { /* ignore */ }
    return NextResponse.json({
      simulated: false, // file contents are real scaffold sources; only RUNTIME behavior is simulated
      notice: "Scaffold sources — NOT compiled or deployed in this sandbox.",
      files,
      extraSol: extra,
    });
  } catch {
    return NextResponse.json({ error: "contracts directory unavailable", files: [] }, { status: 404 });
  }
}
