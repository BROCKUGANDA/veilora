/* Exports compiled contract ABIs for the Next.js app (viem) and contract scripts.
   Run after `hardhat build`: node scripts/export-abis.ts */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const contractsDir = resolve(__dirname, "..");
const artifactsRoot = join(contractsDir, "artifacts", "contracts");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (entry.endsWith(".json") && !entry.endsWith(".dbg.json")) out.push(full);
  }
  return out;
}

if (!existsSync(artifactsRoot)) {
  console.error("No artifacts found. Run `npx hardhat build` first.");
  process.exit(1);
}

const abis: Record<string, unknown> = {};
for (const file of walk(artifactsRoot)) {
  try {
    const art = JSON.parse(readFileSync(file, "utf8")) as { contractName?: string; abi?: unknown };
    if (art.contractName && Array.isArray(art.abi) && art.abi.length > 0) {
      abis[art.contractName] = art.abi;
    }
  } catch {
    /* skip non-artifact json */
  }
}

const names = Object.keys(abis).sort();
if (names.length === 0) {
  console.error("No contract ABIs extracted.");
  process.exit(1);
}

const localOut = join(contractsDir, "deployments", "abis.json");
const appOut = resolve(contractsDir, "..", "lib", "chain", "abis.json");
writeFileSync(localOut, JSON.stringify(abis, null, 2));
mkdirSync(dirname(appOut), { recursive: true });
writeFileSync(appOut, JSON.stringify(abis, null, 2));
console.log(`Exported ${names.length} ABIs: ${names.join(", ")}`);
console.log(`  → ${localOut}`);
console.log(`  → ${appOut}`);
