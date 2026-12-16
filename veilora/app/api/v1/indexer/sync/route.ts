import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/server/api";
import { resolveSession } from "@/lib/server/authz";
import { syncIndexer } from "@/lib/server/indexer";
import { dispatchSafely } from "@/lib/server/webhooks";

export const POST = route(async (req: NextRequest) => {
  const cronSecret = process.env.VEILORA_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    resolveSession(req);
  }
  const result = await syncIndexer();
  void dispatchSafely();
  return ok(result);
});
