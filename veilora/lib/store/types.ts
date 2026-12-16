/* Store domain types shared by slices and UI. */
import type { AppState } from "./schema";
import type {
  ApprovalRequest, Classification, Notif, ToastMsg,
} from "../types";
import type { Perm } from "../rbac";

export type { AppState };
export type { ApprovalRequest, Classification, Notif, ToastMsg };
export type { Perm };

export interface ImportRow {
  name: string;
  team: string;
  compUsd: number;
}
export interface ImportSummary {
  total: number;
  added: number;
  duplicates: string[];
  errors: string[];
}

export type DemoStepKey = "validate" | "encrypt" | "policy" | "approve" | "settle";
export interface DemoStep {
  key: DemoStepKey;
  label: string;
  state: "pending" | "active" | "done" | "failed";
  note?: string;
}
export interface DemoRun {
  active: boolean;
  batchId: string | null;
  batchPeriod: string;
  steps: DemoStep[];
  startedAt: string | null;
  finishedAt: string | null;
  outcome: "running" | "settled" | "blocked";
}

export const DEMO_STEPS: DemoStep[] = [
  { key: "validate", label: "Validate batch & contributors", state: "pending" },
  { key: "encrypt", label: "Encrypt every compensation input", state: "pending" },
  { key: "policy", label: "Evaluate encrypted budget policy", state: "pending" },
  { key: "approve", label: "Collect 2-of-2 officer approvals", state: "pending" },
  { key: "settle", label: "Settle & seal evidence", state: "pending" },
];

export function freshDemoRun(): DemoRun {
  return {
    active: false,
    batchId: null,
    batchPeriod: "",
    steps: DEMO_STEPS.map((s) => ({ ...s })),
    startedAt: null,
    finishedAt: null,
    outcome: "running",
  };
}

export interface Actions {
  connectWallet: () => void;
  disconnectWallet: () => void;
  setPref: (k: keyof AppState["prefs"], v: boolean) => void;
  switchPersona: (memberId: string) => void;

  /* payroll */
  addContributor: (c: { name: string; team: string; wallet: string; compUsd: number }) => void;
  importContributors: (rows: ImportRow[]) => ImportSummary;
  createBatch: (period: string, contributorIds?: string[]) => string;
  removeBatchEntry: (batchId: string, contributorId: string) => void;
  validateBatch: (id: string) => void;
  encryptBatch: (id: string) => Promise<void>;
  requestBatchApproval: (id: string) => void;
  executeBatch: (id: string) => void;
  guidedPayrollDemo: (id?: string) => Promise<void>;
  attemptUnauthorizedDecrypt: (id: string) => void;

  /* approvals */
  decideApproval: (id: string, decision: "approved" | "rejected", reason?: string) => void;
  bulkDecide: (decision: "approved" | "rejected") => number;
  delegateApprovals: (d: { toMemberId?: string; toMemberName?: string; days: number; note: string }) => void;
  revokeDelegation: (id: string) => void;

  /* treasury */
  createBudget: (b: { name: string; period: string; amountUsd: number; policyVersion: string }) => void;
  createTreasuryOperation: (o: { title: string; amountUsd: number; recipient: string }) => Promise<void>;
  grantDisclosure: (d: { scope: string; grantedTo: string; days: number; note: string }) => void;
  revokeDisclosure: (id: string) => void;
  togglePolicy: (id: string) => void;

  /* grants */
  reviewApplication: (programId: string, appId: string, score: number) => void;
  setApplicationStatus: (programId: string, appId: string, status: "approved" | "rejected" | "review" | "submitted") => void;
  disburseMilestone: (programId: string, appId: string, milestoneId: string) => void;
  createProgram: (p: { name: string; description: string; totalUsd: number; eligibility: string[] }) => string;
  submitApplication: (programId: string, a: { applicant: string; title: string; summary: string; requestedUsd: number }) => void;

  /* procurement */
  submitBid: (rfqId: string, vendorName: string, amountUsd: number) => Promise<void>;
  createRfq: (r: { title: string; description: string; criteria: string[]; closesInDays: number }) => string;
  beginEvaluation: (rfqId: string) => void;
  awardBid: (rfqId: string, bidId: string) => void;
  discloseOutcome: (rfqId: string) => void;
  auditEvaluatorDenial: (rfqId: string) => void;

  /* agents */
  createAgent: (a: {
    name: string; purpose: string; capabilities: string[]; spendLimitUsd: number; txLimitUsd: number;
    requiresHumanApproval: boolean; expiresAt: string;
  }) => void;
  setAgentStatus: (id: string, status: "active" | "paused" | "revoked") => void;
  agentPrepare: (agentId: string, op: { action: string; amountUsd: number; justification: string }) => void;

  /* organization */
  inviteMember: (m: { name: string; email: string; role: AppState["members"][number]["role"] }) => void;
  setMemberRole: (id: string, role: AppState["members"][number]["role"]) => void;
  setMemberStatus: (id: string, status: "active" | "invited" | "suspended") => void;
  updateOrg: (p: Partial<AppState["org"]>) => void;
  toggleEmergencyPause: () => void;
  resetWorkspace: () => void;

  /* developer */
  createApiKey: (label: string, scopes: string[]) => string;
  revokeApiKey: (id: string) => void;
  addWebhook: (url: string, events: string[]) => void;
  toggleWebhook: (id: string) => void;
  deleteWebhook: (id: string) => void;
  testWebhook: (id: string) => void;

  /* notifications */
  markAllNotifsRead: () => void;
  dismissNotif: (id: string) => void;
}

export interface Store {
  state: AppState;
  hydrated: boolean;
  currentUser: AppState["members"][number];
  toasts: (ToastMsg & { action?: () => void })[];
  demoRun: DemoRun;
  pushToast: (t: Omit<ToastMsg, "id"> & { action?: () => void }) => void;
  dismissToast: (id: string) => void;
  knotPulse: (strength?: number) => void;
  actions: Actions;
}
