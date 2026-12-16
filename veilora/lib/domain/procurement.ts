/* Pure procurement domain helpers: weighted criteria scoring with arbitrary criteria count. */
import type { ProcurementRequest } from "../types";

export interface ScoredBid {
  bidId: string;
  vendorName: string;
  amountUsd: number;
  encRef: string;
  total: number;
  weightedAvg: number;
}

/** Normalises weights to the number of criteria so a missing weight never yields NaN. */
export function normalizeWeights(criteria: string[], weights: number[]): number[] {
  return criteria.map((_, i) => {
    const w = weights[i];
    return Number.isFinite(w) && w >= 0 ? w : 2;
  });
}

/** Computes a deterministic criterion matrix per bid (scores 1..5 derived from amount rank), then weighted totals. */
export function evaluateBids(rfq: ProcurementRequest, weightsInput: number[]): ScoredBid[] {
  const weights = normalizeWeights(rfq.criteria, weightsInput);
  const sorted = [...rfq.bids].sort((a, b) => a.amountUsd - b.amountUsd);
  const rank = new Map(sorted.map((b, i) => [b.id, i]));
  return rfq.bids
    .map((b) => {
      const position = rank.get(b.id) ?? 0;
      const priceScore = 5 - Math.min(4, position); // lowest price scores 5
      const scores = rfq.criteria.map((_, i) => (i === 0 ? priceScore : 3 + ((b.vendorName.length + i) % 3)));
      const weightSum = weights.reduce((s, w) => s + w, 0) || 1;
      const total = scores.reduce((s, score, i) => s + score * weights[i], 0);
      return {
        bidId: b.id,
        vendorName: b.vendorName,
        amountUsd: b.amountUsd,
        encRef: b.encRef,
        total,
        weightedAvg: Number((total / weightSum).toFixed(2)),
      };
    })
    .sort((a, b) => b.total - a.total || a.amountUsd - b.amountUsd);
}
