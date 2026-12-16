import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { ok, readBody, requireString, route } from "@/lib/server/api";
import { requireOrgSession, requirePerm } from "@/lib/server/authz";
import { insertApiKey, listApiKeys, revokeApiKey, type ApiKeyRow } from "@/lib/server/repo";

function publicKey(row: ApiKeyRow) {
  return {
    id: row.id,
    label: row.label,
    masked: `${row.prefix}${"•".repeat(12)}${row.key_hash.slice(-4)}`,
    scopes: JSON.parse(row.scopes_json) as string[],
    status: row.status,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

export const GET = route(async (req: NextRequest) => {
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:developer.keys");
  return ok({ apiKeys: listApiKeys(auth.orgId).map(publicKey) });
});

export const POST = route(async (req: NextRequest) => {
  const { body } = await readBody<{ orgId?: unknown; label?: unknown; scopes?: unknown }>(req);
  const auth = requireOrgSession(req, requireString(body.orgId, "orgId"));
  requirePerm(auth, "act:developer.keys");
  const label = requireString(body.label, "label", { min: 2, max: 60 });
  const allowedScopes = ["payroll:read", "treasury:read", "evidence:read", "webhooks:write"];
  let scopes = allowedScopes;
  if (Array.isArray(body.scopes)) {
    scopes = body.scopes.filter((s): s is string => typeof s === "string" && allowedScopes.includes(s));
  }
  if (scopes.length === 0) scopes = ["payroll:read", "evidence:read"];
  const token = `vlk_live_${randomBytes(24).toString("base64url")}`;
  const hash = createHash("sha256").update(token).digest("hex");
  const id = `key_${randomUUID()}`;
  const prefix = token.slice(0, 14);
  insertApiKey({ id, orgId: auth.orgId, label, prefix, keyHash: hash, scopes });
  const row = listApiKeys(auth.orgId).find((k) => k.id === id)!;
  return ok({ apiKey: publicKey(row), key: token });
});

export const DELETE = route(async (req: NextRequest) => {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const orgId = req.nextUrl.searchParams.get("orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:developer.keys");
  const revoked = revokeApiKey(auth.orgId, requireString(id, "id"));
  if (!revoked) return ok({ revoked: false });
  return ok({ revoked: true });
});
