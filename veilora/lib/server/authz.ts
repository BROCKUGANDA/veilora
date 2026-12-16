/* Server-side authorization: session cookies, API keys, tenant membership and the shared RBAC matrix. */
import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { can, type Perm } from "@/lib/rbac";
import type { Role } from "@/lib/types";
import { ApiError, rateLimit } from "./api";
import { getSessionFromRequest } from "./auth";
import { getApiKeyByHash, getMember, listOrganizationsForWallet, touchApiKey } from "./repo";

export interface AuthContext {
  kind: "session" | "api_key";
  wallet: string | null;
  tokenHash?: string;
  orgId?: string;
  memberId?: string;
  role?: Role;
  scopes?: string[];
  keyId?: string;
}

export interface OrgAuth extends AuthContext {
  orgId: string;
  role: Role;
  memberId: string;
}

export function resolveSession(req: NextRequest): { tokenHash: string; wallet: string; activeOrgId: string | null } {
  const session = getSessionFromRequest(req);
  if (!session) throw new ApiError(401, "unauthenticated", "Sign in with your wallet to continue");
  return session;
}

/** Resolve either an API key bearer (org-scoped, rate limited) or a browser session. */
export function resolveAuth(req: NextRequest, requestedOrgId?: string | null): AuthContext {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const raw = authHeader.slice("Bearer ".length).trim();
    if (!raw.startsWith("vlk_live_")) throw new ApiError(401, "unauthenticated", "Invalid API key");
    const hash = createHash("sha256").update(raw).digest("hex");
    const key = getApiKeyByHash(hash);
    if (!key) throw new ApiError(401, "unauthenticated", "Invalid or revoked API key");
    rateLimit(`apikey:${key.id}`, 60);
    touchApiKey(key.id);
    const orgId = requestedOrgId || key.org_id;
    if (orgId !== key.org_id) throw new ApiError(404, "not_found", "Organization not found");
    return {
      kind: "api_key",
      wallet: null,
      orgId: key.org_id,
      scopes: JSON.parse(key.scopes_json) as string[],
      keyId: key.id,
    };
  }
  const session = resolveSession(req);
  const orgId = requestedOrgId || session.activeOrgId || undefined;
  const auth: AuthContext = { kind: "session", wallet: session.wallet, tokenHash: session.tokenHash, orgId };
  if (orgId) {
    const member = getMember(orgId, session.wallet);
    if (!member || member.status !== "active") {
      throw new ApiError(404, "not_found", "Organization not found");
    }
    auth.memberId = member.id;
    auth.role = member.role as Role;
  }
  return auth;
}

export function requireApiScope(auth: AuthContext, scope: string | null): void {
  if (auth.kind !== "api_key") return;
  if (!scope) throw new ApiError(403, "forbidden", "API keys cannot access this endpoint");
  if (!auth.scopes?.includes(scope)) throw new ApiError(403, "forbidden", `API key lacks required scope: ${scope}`);
}

/** Resolve a session (never an API key) with an explicit organization membership. */
export function requireOrgSession(req: NextRequest, orgIdInput?: string | null): OrgAuth {
  const auth = resolveAuth(req, orgIdInput);
  if (auth.kind !== "session") throw new ApiError(403, "forbidden", "Wallet session required for this action");
  if (!auth.orgId) throw new ApiError(422, "validation_error", "orgId is required or select an active organization");
  const member = getMember(auth.orgId, auth.wallet!);
  if (!member || member.status !== "active") throw new ApiError(404, "not_found", "Organization not found");
  return { ...auth, orgId: auth.orgId, role: member.role as Role, memberId: member.id };
}

export function requirePerm(auth: AuthContext, perm: Perm): void {
  if (auth.kind === "api_key") throw new ApiError(403, "forbidden", "API keys are read-only");
  if (!auth.role || !can(auth.role, perm)) {
    throw new ApiError(403, "forbidden", `Role ${auth.role ?? "unknown"} lacks permission ${perm}`);
  }
}

export function organizationsForWallet(wallet: string) {
  return listOrganizationsForWallet(wallet).map((o) => ({
    id: o.id,
    name: o.name,
    kind: o.kind,
    role: o.role as Role,
    createdAt: o.created_at,
  }));
}
