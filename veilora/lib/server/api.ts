/* API helpers: consistent response envelope, error taxonomy, idempotency and rate limiting. */
import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getAddress, isAddress } from "viem";
import { consumeRateLimit, getIdempotency, insertIdempotency } from "./repo";
import { log } from "./log";
import { MAX_JSON_BODY_BYTES, assertBodyWithinLimit, isSameOrigin } from "./security";

export type ApiErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "disclosure_denied"
  | "not_found"
  | "idempotency_conflict"
  | "policy_version_mismatch"
  | "duplicate"
  | "invalid_encrypted_input"
  | "validation_error"
  | "contract_paused"
  | "rate_limited"
  | "rpc_degraded"
  | "internal_error";

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly retryAfterSec?: number;

  constructor(status: number, code: ApiErrorCode, message: string, retryAfterSec?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export function jsonError(err: unknown, route = "api"): NextResponse {
  if (err instanceof ApiError) {
    const headers: Record<string, string> = {};
    if (err.retryAfterSec) headers["Retry-After"] = String(err.retryAfterSec);
    return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status, headers });
  }
  log("error", { route, msg: String((err as Error)?.message ?? err) });
  return NextResponse.json({ error: { code: "internal_error", message: "Unexpected server error" } }, { status: 500 });
}

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data, sim: false }, { status });
}

/** Reject cross-origin cookie-authenticated mutations (CSRF) before the handler runs. */
export function assertSameOrigin(req: NextRequest): void {
  const ok = isSameOrigin({
    method: req.method,
    authorization: req.headers.get("authorization"),
    origin: req.headers.get("origin"),
    referer: req.headers.get("referer"),
    host: req.headers.get("host") ?? new URL(req.url).host,
  });
  if (!ok) throw new ApiError(403, "forbidden", "Cross-origin request refused");
}

/** Wrap a Next.js route handler so thrown ApiErrors map to the documented error envelope. */
export function route<Ctx = unknown>(handler: (req: NextRequest, ctx: Ctx) => Promise<NextResponse> | NextResponse) {
  return async (req: NextRequest, ctx: Ctx): Promise<NextResponse> => {
    try {
      const declared = Number(req.headers.get("content-length") ?? 0);
      if (declared > MAX_JSON_BODY_BYTES) {
        throw new ApiError(413, "validation_error", `Request body exceeds ${MAX_JSON_BODY_BYTES} bytes`);
      }
      assertSameOrigin(req);
      return await handler(req, ctx);
    } catch (err) {
      return jsonError(err, new URL(req.url).pathname);
    }
  };
}

export async function readJson<T>(req: NextRequest): Promise<T> {
  const raw = await req.text();
  try {
    assertBodyWithinLimit(raw);
  } catch {
    throw new ApiError(413, "validation_error", `Request body exceeds ${MAX_JSON_BODY_BYTES} bytes`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ApiError(422, "validation_error", "Request body must be valid JSON");
  }
}

/** Reads raw body text + parsed JSON once so handlers can hash the exact request body for idempotency. */
export async function readBody<T>(req: NextRequest): Promise<{ raw: string; body: T }> {
  const raw = await req.text();
  try {
    assertBodyWithinLimit(raw);
  } catch {
    throw new ApiError(413, "validation_error", `Request body exceeds ${MAX_JSON_BODY_BYTES} bytes`);
  }
  try {
    return { raw, body: JSON.parse(raw) as T };
  } catch {
    throw new ApiError(422, "validation_error", "Request body must be valid JSON");
  }
}

export function requireString(value: unknown, field: string, opts?: { min?: number; max?: number; pattern?: RegExp }): string {
  if (typeof value !== "string" || value.trim().length < (opts?.min ?? 1)) {
    throw new ApiError(422, "validation_error", `${field} is required`);
  }
  const v = value.trim();
  if (opts?.max && v.length > opts.max) throw new ApiError(422, "validation_error", `${field} is too long (max ${opts.max})`);
  if (opts?.pattern && !opts.pattern.test(v)) throw new ApiError(422, "validation_error", `${field} has an invalid format`);
  return v;
}

export function requireAddress(value: unknown, field: string): `0x${string}` {
  const v = requireString(value, field);
  if (!isAddress(v)) throw new ApiError(422, "validation_error", `${field} must be a valid address`);
  return getAddress(v);
}

export function requireInt(value: unknown, field: string, opts?: { min?: number; max?: number }): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new ApiError(422, "validation_error", `${field} must be an integer`);
  }
  if (opts?.min !== undefined && value < opts.min) throw new ApiError(422, "validation_error", `${field} must be >= ${opts.min}`);
  if (opts?.max !== undefined && value > opts.max) throw new ApiError(422, "validation_error", `${field} must be <= ${opts.max}`);
  return value;
}

export function requireEnum<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  const v = requireString(value, field);
  if (!(allowed as readonly string[]).includes(v)) {
    throw new ApiError(422, "validation_error", `${field} must be one of: ${allowed.join(", ")}`);
  }
  return v as T;
}

export function optionalString(value: unknown, field: string, opts?: { max?: number }): string | undefined {
  if (value === undefined || value === null) return undefined;
  return requireString(value, field, opts);
}

export function requireBytes32(value: unknown, field: string): `0x${string}` {
  const v = requireString(value, field);
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new ApiError(422, "validation_error", `${field} must be a 32-byte hex value`);
  return v as `0x${string}`;
}

export function requireTxHash(value: unknown, field = "txHash"): `0x${string}` {
  const v = requireString(value, field);
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new ApiError(422, "validation_error", `${field} must be a 32-byte transaction hash`);
  return v as `0x${string}`;
}

export function requireIdempotencyKey(req: NextRequest): string {
  const key = req.headers.get("idempotency-key")?.trim();
  if (!key || key.length < 8 || key.length > 128) {
    throw new ApiError(422, "validation_error", "Idempotency-Key header is required (8–128 characters)");
  }
  return key;
}

export function rateLimit(key: string, limitPerMinute: number, windowMs = 60_000): void {
  const result = consumeRateLimit(key, windowMs, limitPerMinute);
  if (!result.allowed) {
    throw new ApiError(429, "rate_limited", `Rate limit exceeded (${limitPerMinute} requests/minute)`, result.retryAfterSec);
  }
}

/**
 * Executes a mutating handler at most once per Idempotency-Key + org:
 * same key + same body hash returns the stored response; different body hash → 409 idempotency_conflict.
 */
export async function withIdempotency<T>(
  req: NextRequest,
  orgId: string,
  handler: () => Promise<T>,
  rawBody?: string,
): Promise<NextResponse> {
  const key = requireIdempotencyKey(req);
  const bodyText = rawBody ?? (await req.clone().text());
  const requestHash = createHash("sha256").update(bodyText).digest("hex");
  const existing = getIdempotency(key, orgId);
  if (existing) {
    if (existing.request_hash !== requestHash) {
      throw new ApiError(409, "idempotency_conflict", "This Idempotency-Key was already used with a different request body");
    }
    return NextResponse.json(JSON.parse(existing.response_json ?? "{}"));
  }
  const data = await handler();
  const responseBody = { data, sim: false };
  insertIdempotency(key, orgId, requestHash, JSON.stringify(responseBody));
  return NextResponse.json(responseBody);
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}
