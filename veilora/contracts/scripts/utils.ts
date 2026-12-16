/* Shared helpers for VEILORA contract scripts (env loading, deployment manifest). */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const CONTRACTS_DIR = resolve(__dirname, "..");
export const APP_DIR = resolve(CONTRACTS_DIR, "..");

/** Loads .env from the contracts folder if present (does not override existing env). */
export function loadEnv(): void {
  const envPath = join(CONTRACTS_DIR, ".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing required environment variable ${name}. Copy contracts/.env.example → contracts/.env and fill it.`);
    process.exit(1);
  }
  return v;
}

export interface DeploymentManifest {
  status: "undeployed" | "deployed";
  chainId: number;
  deployedAt?: string;
  deployer?: string;
  blockNumber?: string;
  contracts: Record<string, string>;
}

export const DEPLOYMENT_PATH = join(CONTRACTS_DIR, "deployments", "bscTestnet.json");
export const EVIDENCE_PATH = join(CONTRACTS_DIR, "deployments", "bscTestnet.evidence.json");

export function readDeployment(): DeploymentManifest {
  return JSON.parse(readFileSync(DEPLOYMENT_PATH, "utf8")) as DeploymentManifest;
}
