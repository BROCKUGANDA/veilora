/* Versioned workspace persistence schema + validation (v2). Invalid/corrupt state never crashes the app. */
import * as D from "../data";
import type {
  Agent, ApiKey, ApprovalDelegation, ApprovalRequest, AuditEvent, Budget, DisclosureGrant,
  FinancialOperation, GrantProgram, Member, Notif, PayrollBatch, PayrollContributor, PolicyRule,
  Prefs, ProcurementRequest, ToastMsg, TreasuryAsset, Vendor, WalletState, Webhook,
} from "../types";

export const STORAGE_KEY = "veilora.workspace.v2";
export const LEGACY_STORAGE_KEY = "veilora.workspace.v1";
export const SCHEMA_VERSION = 2;

export interface AppState {
  org: typeof D.ORG;
  members: Member[];
  assets: TreasuryAsset[];
  budgets: Budget[];
  policies: PolicyRule[];
  contributors: PayrollContributor[];
  batches: PayrollBatch[];
  programs: GrantProgram[];
  vendors: Vendor[];
  rfqs: ProcurementRequest[];
  agents: Agent[];
  approvals: ApprovalRequest[];
  operations: FinancialOperation[];
  audit: AuditEvent[];
  notifs: Notif[];
  apiKeys: ApiKey[];
  webhooks: Webhook[];
  disclosures: DisclosureGrant[];
  delegations: ApprovalDelegation[];
  wallet: WalletState;
  prefs: Prefs;
  emergencyPaused: boolean;
  personaId: string;
}

export function seedState(): AppState {
  return {
    org: { ...D.ORG },
    members: D.MEMBERS.map((m) => ({ ...m })),
    assets: D.ASSETS.map((a) => ({ ...a })),
    budgets: D.BUDGETS.map((b) => ({ ...b })),
    policies: D.POLICIES.map((p) => ({ ...p })),
    contributors: D.CONTRIBUTORS.map((c) => ({ ...c })),
    batches: D.BATCHES.map((b) => ({
      ...b,
      entries: b.entries.map((e) => ({ ...e })),
      evidence: b.evidence.map((e) => ({ ...e })),
      history: b.history.map((h) => ({ ...h })),
    })),
    programs: D.GRANT_PROGRAMS.map((p) => ({
      ...p,
      applications: p.applications.map((a) => ({ ...a, milestones: a.milestones.map((m) => ({ ...m })) })),
    })),
    vendors: D.VENDORS.map((v) => ({ ...v })),
    rfqs: D.RFQS.map((r) => ({ ...r, bids: r.bids.map((b) => ({ ...b })) })),
    agents: D.AGENTS.map((a) => ({ ...a, executions: a.executions.map((e) => ({ ...e })) })),
    approvals: D.APPROVALS.map((a) => ({ ...a, decisions: a.decisions.map((d) => ({ ...d })) })),
    operations: D.OPERATIONS.map((o) => ({ ...o })),
    audit: D.AUDIT.map((a) => ({ ...a })),
    notifs: D.NOTIFS.map((n) => ({ ...n })),
    apiKeys: D.API_KEYS.map((k) => ({ ...k })),
    webhooks: D.WEBHOOKS.map((w) => ({ ...w, deliveries: w.deliveries.map((d) => ({ ...d })) })),
    disclosures: D.DISCLOSURES.map((d) => ({ ...d })),
    delegations: [],
    wallet: { connected: false, address: "", provider: "", simulated: true },
    prefs: { motion: true, sound: false, haptics: false, compact: false, veil: false },
    emergencyPaused: false,
    personaId: D.CURRENT_USER_ID,
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

const REQUIRED_ARRAYS = [
  "members", "assets", "budgets", "policies", "contributors", "batches", "programs", "vendors",
  "rfqs", "agents", "approvals", "operations", "audit", "notifs", "apiKeys", "webhooks", "disclosures",
] as const;

/** Validates persisted state shape and merges it over fresh seed defaults. Returns null on any corruption. */
export function validateState(input: unknown): AppState | null {
  if (!isObject(input)) return null;
  for (const key of REQUIRED_ARRAYS) {
    if (!Array.isArray(input[key])) return null;
  }
  if (!isObject(input.org) || typeof input.org.name !== "string") return null;
  if (!isObject(input.prefs) || !isObject(input.wallet)) return null;
  if (typeof input.personaId !== "string") return null;
  if (input.emergencyPaused !== undefined && typeof input.emergencyPaused !== "boolean") return null;
  if (input.delegations !== undefined && !Array.isArray(input.delegations)) return null;

  const base = seedState();
  const state = {
    ...base,
    ...(input as unknown as Partial<AppState>),
    org: { ...base.org, ...(input.org as unknown as Partial<AppState["org"]>) },
    prefs: { ...base.prefs, ...(input.prefs as unknown as Partial<Prefs>) },
    wallet: { ...base.wallet, ...(input.wallet as unknown as Partial<WalletState>) },
    delegations: Array.isArray(input.delegations) ? (input.delegations as ApprovalDelegation[]) : [],
    emergencyPaused: Boolean(input.emergencyPaused),
  };
  const members = state.members as Member[];
  if (!members.some((m) => m.id === state.personaId)) state.personaId = D.CURRENT_USER_ID;
  return state;
}

/** Parses and validates a persisted v2 envelope `{ v: 2, state }`. Legacy v1 / malformed input returns null. */
export function parsePersisted(raw: string | null | undefined): AppState | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.v !== SCHEMA_VERSION) return null;
    return validateState(parsed.state);
  } catch {
    return null;
  }
}

export interface PersistedEnvelope {
  v: typeof SCHEMA_VERSION;
  state: AppState;
}

export function serializeState(state: AppState): string {
  const envelope: PersistedEnvelope = { v: SCHEMA_VERSION, state };
  return JSON.stringify(envelope);
}

export type { ToastMsg };
