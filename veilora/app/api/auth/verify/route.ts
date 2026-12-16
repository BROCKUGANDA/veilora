import { NextRequest } from "next/server";
import { ok, readJson, requireString, route } from "@/lib/server/api";
import { cookieOptions, SESSION_COOKIE, verifySiweAndCreateSession } from "@/lib/server/auth";
import { organizationsForWallet } from "@/lib/server/authz";
import { setSessionOrg } from "@/lib/server/repo";
import { hashToken } from "@/lib/server/auth";

export const POST = route(async (req: NextRequest) => {
  const body = await readJson<{ message?: unknown; signature?: unknown }>(req);
  const message = requireString(body.message, "message", { max: 2000 });
  const signature = requireString(body.signature, "signature", { max: 500 });
  const host = req.headers.get("host") ?? new URL(req.url).host;
  const { token, wallet, expiresAt } = await verifySiweAndCreateSession({ message, signature, expectedDomain: host });
  const organizations = organizationsForWallet(wallet);
  const activeOrgId = organizations[0]?.id ?? null;
  if (activeOrgId) setSessionOrg(hashToken(token), activeOrgId);
  const res = ok({ wallet, organizations, activeOrgId, expiresAt });
  res.cookies.set(SESSION_COOKIE, token, cookieOptions());
  return res;
});
