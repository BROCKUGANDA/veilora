/* Shared HTTP hardening helpers: security headers, same-origin (CSRF) checks and body limits.
   Pure functions (no Next.js imports) so they are unit-testable without a request harness. */

export const MAX_JSON_BODY_BYTES = 1_000_000;

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https: wss:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; "),
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "X-Robots-Tag": "noindex, nofollow",
};

export function applySecurityHeaders(headers: Headers): void {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
}

/** Host portion of an Origin/Referer value, or null when unparsable. */
export function originHost(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Same-origin verdict for a mutating request.
 * - Bearer/API-key requests use a custom header (not ambient cookie auth) and are exempt.
 * - No Origin/Referer (server-to-server, curl, tests) is allowed.
 * - A present Origin (or Referer fallback) must match the request Host.
 */
export function isSameOrigin(opts: {
  method: string;
  authorization?: string | null;
  origin?: string | null;
  referer?: string | null;
  host?: string | null;
}): boolean {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(opts.method.toUpperCase())) return true;
  if (opts.authorization?.startsWith("Bearer ")) return true;
  const candidate = originHost(opts.origin) ?? originHost(opts.referer);
  if (!candidate) return true;
  const host = opts.host?.toLowerCase();
  if (!host) return true;
  return candidate === host;
}

export function assertBodyWithinLimit(text: string): void {
  if (new TextEncoder().encode(text).length > MAX_JSON_BODY_BYTES) {
    throw new RangeError(`Request body exceeds ${MAX_JSON_BODY_BYTES} bytes`);
  }
}
