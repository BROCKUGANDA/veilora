import { NextRequest } from "next/server";
import { ok, rateLimit, route } from "@/lib/server/api";
import { createNonce } from "@/lib/server/auth";

export const GET = route(async (req: NextRequest) => {
  const address = req.nextUrl.searchParams.get("address") ?? "";
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  rateLimit(`nonce:${ip}`, 20);
  const host = req.headers.get("host") ?? new URL(req.url).host;
  const origin = req.headers.get("origin") ?? `${req.nextUrl.protocol}//${host}`;
  return ok(createNonce(address, host, origin));
});
