/* Client-side chain helpers: bytes32 labels, explorer links, deployed contract lookup. */
import { keccak256, stringToBytes, stringToHex, hexToString, isAddress, type Hex } from "viem";
import { BSC_EXPLORER_ADDRESS, BSC_EXPLORER_TX, DEPLOYMENT, type ContractName } from "@/lib/chain/deployment";

/** bytes32 label with keccak256(string) — matches the contracts' bytes32 period/policy/program ids. */
export function labelHash(label: string, salt?: string): Hex {
  return keccak256(stringToBytes(salt ? `${label}:${salt}` : label));
}

export function uniqueLabelHash(label: string): Hex {
  return keccak256(stringToHex(`${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`));
}

export function decodeLabel(hex: string | null | undefined): string {
  if (!hex || !/^0x[0-9a-fA-F]{64}$/.test(hex) || hex === `0x${"0".repeat(64)}`) return "—";
  try {
    const text = hexToString(hex as Hex);
    const cleaned = text.replace(/\0/g, "");
    if (cleaned && /^[\x20-\x7e]+$/.test(cleaned)) return cleaned;
  } catch { /* not ASCII */ }
  return `${hex.slice(0, 10)}…${hex.slice(-6)}`;
}

export function txUrl(hash: string | null | undefined): string | null {
  if (!hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) return null;
  return `${BSC_EXPLORER_TX}${hash}`;
}

export function addressUrl(address: string | null | undefined): string | null {
  if (!address || !isAddress(address)) return null;
  return `${BSC_EXPLORER_ADDRESS}${address}`;
}

export function shortHex(value: string | null | undefined, head = 10, tail = 6): string {
  if (!value) return "—";
  return value.length <= head + tail ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function contractAddress(name: ContractName): `0x${string}` {
  const address = DEPLOYMENT.contracts[name];
  if (!address) throw new Error(`Contract ${name} is not configured in the deployment manifest.`);
  return address;
}

export function isValidAddress(value: string): value is `0x${string}` {
  return /^0x[0-9a-fA-F]{40}$/.test(value.trim()) && isAddress(value.trim());
}

/** USD → vcUSD base units (2 decimals). */
export function usdToUnits(usd: number): bigint {
  return BigInt(Math.round(usd * 100));
}

export function formatUnitsUsd(units: bigint | null | undefined, decimals = 2): string {
  if (units === null || units === undefined) return "—";
  const divisor = 10 ** decimals;
  const whole = units / BigInt(divisor);
  const frac = units % BigInt(divisor);
  return `$${Number(whole).toLocaleString()}.${frac.toString().padStart(decimals, "0")}`;
}
