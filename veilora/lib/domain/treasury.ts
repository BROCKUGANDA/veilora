/* Pure treasury domain helpers: reference health score and runway formatting. */
import type { Budget, TreasuryAsset } from "../types";

export interface TreasuryHealth {
  score: number;
  runwayMonths: number;
  budgetUtilization: number;
}

export function treasuryHealth(assets: TreasuryAsset[], budgets: Budget[], monthlyBurnUsd = 26000): TreasuryHealth {
  const publicTotal = assets.reduce((s, a) => s + a.usdReference, 0);
  const totalBudget = budgets.reduce((s, b) => s + b.amountUsd, 0);
  const spent = budgets.reduce((s, b) => s + b.spentUsd, 0);
  const runwayMonths = monthlyBurnUsd > 0 ? publicTotal / monthlyBurnUsd : 0;
  const utilization = totalBudget > 0 ? spent / totalBudget : 0;
  const score = Math.max(0, Math.min(100, Math.round(70 + Math.min(20, runwayMonths) - utilization * 25)));
  return { score, runwayMonths, budgetUtilization: utilization };
}

export function formatRunway(months: number): string {
  if (!Number.isFinite(months)) return "—";
  return `${months.toFixed(1)} months`;
}
