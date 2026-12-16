/* Pure payroll domain helpers: CSV parsing/validation, totals, bands, policy evaluation input. */
import type { PayrollBatch, PayrollEntry } from "../types";

export interface CsvRow {
  name: string;
  team: string;
  compUsd: number;
}

export interface ParsedCsv {
  rows: CsvRow[];
  dupes: string[];
  errors: string[];
}

export const POLICY_LIMITS = { perContributorCapUsd: 6000 } as const;

/** Tolerant money parser: "$3,200", "3 200", "3200.00" → 3200 | null. */
export function parseMoneyInput(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Single source of truth for CSV import (used by both UI preview and store import).
 * Detects malformed lines, invalid amounts, names < 2 chars and duplicates against both the
 * existing roster and earlier rows in the same file.
 */
export function parseCsvRows(text: string, existingNames: string[]): ParsedCsv {
  const rows: CsvRow[] = [];
  const dupes: string[] = [];
  const errors: string[] = [];
  const seen = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  lines.forEach((line, index) => {
    const parts = line.split(",").map((p) => p.trim());
    const [name = "", team = "", rawComp = ""] = parts;
    if (parts.length < 3) {
      errors.push(`Line ${index + 1}: expected "name, team, compensation"`);
      return;
    }
    if (name.length < 2) {
      errors.push(`Line ${index + 1}: invalid name "${name}"`);
      return;
    }
    if (name.toLowerCase() === "name" && rawComp.toLowerCase() === "compensation") {
      return; // header row
    }
    const amount = parseMoneyInput(rawComp);
    if (amount === null || amount <= 0 || amount > 100_000) {
      errors.push(`Line ${index + 1}: invalid compensation "${rawComp}" for ${name}`);
      return;
    }
    if (seen.has(name.toLowerCase())) {
      dupes.push(name);
      return;
    }
    seen.add(name.toLowerCase());
    rows.push({ name, team: team || "Unassigned", compUsd: amount });
  });
  return { rows, dupes, errors };
}

export function computeBatchTotal(entries: Pick<PayrollEntry, "amountUsd">[]): number {
  return entries.reduce((sum, e) => sum + e.amountUsd, 0);
}

export interface PayrollBand {
  min: number;
  max: number;
  median: number;
  cap: number;
  overCap: number;
  width: number;
}

export function computePayrollBand(entries: Pick<PayrollEntry, "amountUsd">[], cap = POLICY_LIMITS.perContributorCapUsd): PayrollBand | null {
  if (entries.length === 0) return null;
  const amounts = entries.map((e) => e.amountUsd).sort((a, b) => a - b);
  const min = amounts[0];
  const max = amounts[amounts.length - 1];
  return {
    min,
    max,
    median: amounts[Math.floor(amounts.length / 2)],
    cap,
    overCap: amounts.filter((a) => a > cap).length,
    width: max - min,
  };
}

export interface PayrollLintItem {
  level: "critical" | "warning" | "info";
  text: string;
}

export function lintPayrollBatch(batch: Pick<PayrollBatch, "entries">, budgetRemainingUsd: number): PayrollLintItem[] {
  const items: PayrollLintItem[] = [];
  const seen = new Set<string>();
  for (const e of batch.entries) {
    if (seen.has(e.contributorId)) {
      items.push({ level: "critical", text: `Duplicate entry: ${e.contributorName} appears twice — settlement would double-pay.` });
    }
    seen.add(e.contributorId);
    if (!(e.amountUsd > 0)) items.push({ level: "critical", text: `Zero/negative amount for ${e.contributorName}.` });
    if (e.amountUsd > POLICY_LIMITS.perContributorCapUsd) {
      items.push({ level: "warning", text: `${e.contributorName} exceeds the per-cap reference cap ($${POLICY_LIMITS.perContributorCapUsd.toLocaleString()}) — limit check will fail.` });
    }
  }
  if (computeBatchTotal(batch.entries) > budgetRemainingUsd) {
    items.push({ level: "critical", text: "Batch total exceeds the remaining monthly compensation budget reference — budget policy will reject." });
  }
  if (batch.entries.length === 0) items.push({ level: "info", text: "Batch is empty — add contributors before validation." });
  if (items.length === 0) items.push({ level: "info", text: "No anomalies detected: no duplicates, no cap overruns, total within budget reference." });
  return items;
}
