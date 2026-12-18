/* Sign-In With Ethereum (EIP-4361) flow, sessions and cookies for live mode. */
import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { getAddress, isAddress, verifyMessage } from "viem";
import { consumeNonce, deleteSessionRow, deleteSessionsForWallet, getSessionRow, insertNonce, insertSession, type SessionRow } from "./repo";
import { ApiError } from "./api";

export const SESSION_COOKIE = "veilora_session";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const NONCE_TTL_MS = 10 * 60 * 1000;
export const ALLOWED_CHAIN_ID = 97;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface NonceResponse {
  nonce: string;
  message: string;
  expiresAt: string;
}

export function createSiweMessage(params: {
  domain: string;
  address: `0x${string}`;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  uri: string;
}): string {
  return [
    `${params.domain} wants you to sign in with your Ethereum account:`,
    params.address,
    "",
    "Sign in to VEILORA",
    "",
    `URI: ${params.uri}`,
    "Version: 1",
    `Chain ID: ${ALLOWED_CHAIN_ID}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
    `Expiration Time: ${params.expiresAt}`,
  ].join("\n");
}

export function createNonce(addressInput: string, host: string, origin?: string): NonceResponse {
  if (!isAddress(addressInput)) throw new ApiError(422, "validation_error", "address must be a valid EVM address");
  const address = getAddress(addressInput);
  const nonce = randomBytes(16).toString("hex");
  const now = Date.now();
  const expiresAt = new Date(now + NONCE_TTL_MS).toISOString();
  const issuedAt = new Date(now).toISOString();

  insertNonce(nonce, address, expiresAt);
  const domain = host || "localhost:3000";
  const message = createSiweMessage({
    domain,
    address,
    nonce,
    issuedAt,
    expiresAt,
    uri: origin || `http://${domain}`,
  });
  return { nonce, message, expiresAt };
}

export interface ParsedSiwe {
  domain: string;
  address: string;
  nonce: string;
  chainId: number;
  expirationTime: string | null;
}

export function parseSiweMessage(message: string): ParsedSiwe {
  const lines = message.split(/\r?\n/);
  const domainMatch = lines[0]?.match(/^(.+) wants you to sign in with your Ethereum account:$/);
  if (!domainMatch) throw new ApiError(422, "validation_error", "Malformed SIWE message (domain line)");
  const address = lines[1]?.trim() ?? "";
  if (!isAddress(address)) throw new ApiError(422, "validation_error", "Malformed SIWE message (address)");
  const field = (name: string): string | undefined => {
    const prefix = `${name}: `;
    const line = lines.find((l) => l.startsWith(prefix));
    return line?.slice(prefix.length).trim();
  };
  const nonce = field("Nonce");
  const chainRaw = field("Chain ID");
  const expirationTime = field("Expiration Time") ?? null;
  if (!nonce || !chainRaw) throw new ApiError(422, "validation_error", "Malformed SIWE message (missing fields)");
  const chainId = Number(chainRaw);
  if (!Number.isInteger(chainId)) throw new ApiError(422, "validation_error", "Malformed SIWE chain ID");
  return { domain: domainMatch[1], address, nonce, chainId, expirationTime };
}

export interface SessionAuth {
  tokenHash: string;
  wallet: string;
  activeOrgId: string | null;
  expiresAt: string;
}

export async function verifySiweAndCreateSession(params: {
  message: string;
  signature: string;
  expectedDomain?: string;
}): Promise<{ token: string; wallet: `0x${string}`; expiresAt: string }> {
  const parsed = parseSiweMessage(params.message);
  if (parsed.chainId !== ALLOWED_CHAIN_ID) {
    throw new ApiError(401, "unauthenticated", "SIWE message must target chain ID 97 (BNB Smart Chain testnet)");
  }
  if (params.expectedDomain && parsed.domain !== params.expectedDomain) {
    throw new ApiError(401, "unauthenticated", "SIWE domain mismatch");
  }
  if (parsed.expirationTime) {
    const expires = new Date(parsed.expirationTime).getTime();
    if (!Number.isFinite(expires) || expires < Date.now()) {
      throw new ApiError(401, "unauthenticated", "SIWE message already expired");
    }
  }
  const nonceRow = consumeNonce(parsed.nonce, parsed.address);
  if (!nonceRow) throw new ApiError(401, "unauthenticated", "Unknown, reused or expired SIWE nonce");
  if (new Date(nonceRow.expires_at).getTime() < Date.now()) {
    throw new ApiError(401, "unauthenticated", "SIWE nonce expired");
  }
  let valid = false;
  try {
    valid = await verifyMessage({
      address: getAddress(parsed.address),
      message: params.message,
      signature: params.signature as `0x${string}`,
    });
  } catch {
    valid = false;
  }
  if (!valid) throw new ApiError(401, "unauthenticated", "SIWE signature verification failed");

  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  insertSession({ tokenHash, wallet: parsed.address, expiresAt });
  return { token, wallet: getAddress(parsed.address), expiresAt };
}

export function cookieOptions(maxAgeSeconds = SESSION_TTL_MS / 1000) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function getSessionFromRequest(req: NextRequest): SessionAuth | null {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = getSessionRow(tokenHash);
  if (!row) return null;
  return { tokenHash, wallet: row.wallet, activeOrgId: row.active_org_id, expiresAt: row.expires_at };
}

export function getSessionRaw(tokenHash: string): SessionRow | undefined {
  return getSessionRow(tokenHash);
}

export function destroySession(tokenHash: string): void {
  deleteSessionRow(tokenHash);
}

/** Revoke all sessions for a wallet (incident response for suspected key compromise). */
export function revokeAllSessionsForWallet(wallet: string): number {
  return deleteSessionsForWallet(wallet);
}
