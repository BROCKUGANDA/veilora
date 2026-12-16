import type { NextRequest } from "next/server";
import {
  ApiError,
  ok,
  readBody,
  requireAddress,
  requireString,
  requireTxHash,
  route,
  withIdempotency,
} from "@/lib/server/api";
import { requireApiScope, requireOrgSession, requirePerm, resolveAuth } from "@/lib/server/authz";
import { listBatches, listEntries } from "@/lib/server/repo";
import { recordBatchCreated, type BatchEntryInput } from "@/lib/server/sync";

export const GET = route(async (req: NextRequest) => {
  const orgIdParam = req.nextUrl.searchParams.get("orgId");
  const auth = resolveAuth(req, orgIdParam);
  if (!auth.orgId) throw new ApiError(422, "validation_error", "orgId is required or select an active organization");
  if (auth.kind === "api_key") requireApiScope(auth, "payroll:read");
  else requirePerm(auth, "view:payroll");
  const batches = listBatches(auth.orgId).map((b) => ({ ...b, entries: listEntries(b.id) }));
  return ok({ batches });
});

interface CreateBatchBody {
  orgId?: unknown;
  txHash?: unknown;
  period?: unknown;
  entries?: unknown;
}

export const POST = route(async (req: NextRequest) => {
  const { raw, body } = await readBody<CreateBatchBody>(req);
  const orgId = requireString(body.orgId, "orgId");
  const auth = requireOrgSession(req, orgId);
  requirePerm(auth, "act:payroll.create");
  return withIdempotency(
    req,
    auth.orgId,
    async () => {
      const txHash = requireTxHash(body.txHash);
      const periodLabel = requireString(body.period, "period", { min: 3, max: 60 });
      if (!Array.isArray(body.entries) || body.entries.length === 0) {
        throw new ApiError(422, "validation_error", "entries array is required");
      }
      const entries: BatchEntryInput[] = body.entries.map((rawEntry, i) => {
        if (!rawEntry || typeof rawEntry !== "object") throw new ApiError(422, "validation_error", `entries[${i}] invalid`);
        const e = rawEntry as Record<string, unknown>;
        return {
          name: e.name ? requireString(e.name, `entries[${i}].name`, { max: 80 }) : undefined,
          team: e.team ? requireString(e.team, `entries[${i}].team`, { max: 60 }) : undefined,
          recipient: requireAddress(e.recipient, `entries[${i}].recipient`),
        };
      });
      return recordBatchCreated({ orgId: auth.orgId, txHash, wallet: auth.wallet as `0x${string}`, periodLabel, entries });
    },
    raw,
  );
});
