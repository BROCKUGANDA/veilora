/* ============================================================================
   VEILORA role-based access control (RBAC).
   One authoritative matrix drives everything: navigation filtering, route
   guards and per-action gating. In this sandbox the matrix is enforced in the
   client (demo authentication is simulated); the production deployment applies
   the identical matrix server-side and at the smart-contract layer
   (disclosure grants + role allow-lists on Zama fhEVM).

   IMPORTANT — access to confidential values is NEVER granted by role alone:
   decryption requires a disclosure grant (time-boxed, audited). RBAC decides
   what screens and actions you may reach, never what plaintext you may see.
   ============================================================================ */

import type { Role } from "./types";

/** Permissions are coarse, auditable action keys. */
export type Perm =
  | "view:command"
  | "view:treasury"
  | "view:payroll"
  | "view:grants"
  | "view:procurement"
  | "view:agents"
  | "view:intelligence"
  | "view:activity"
  | "view:approvals"
  | "view:developer"
  | "view:organization"
  | "act:payroll.create"
  | "act:payroll.encrypt"
  | "act:payroll.execute"
  | "act:approval.decide"
  | "act:approval.bulk"
  | "act:treasury.operate"
  | "act:treasury.budget"
  | "act:disclosure.grant"
  | "act:grants.review"
  | "act:grants.disburse"
  | "act:procurement.evaluate"
  | "act:procurement.award"
  | "act:agents.manage"
  | "act:agents.operate"
  | "act:org.manage"
  | "act:org.invite"
  | "act:security.pause"
  | "act:developer.keys"
  | "act:evidence.export";

export interface RoleAccess {
  routes: string[];                 /* module roots the role may open */
  perms: Perm[];                    /* actions the role may perform */
  /** one-line, user-facing rationale shown in the Access-denied panel */
  rationale: string;
}

export const ROLE_ACCESS: Record<Role, RoleAccess> = {
  "Organization owner": {
    routes: ["*"],
    perms: [
      "view:command", "view:treasury", "view:payroll", "view:grants", "view:procurement",
      "view:agents", "view:intelligence", "view:activity", "view:approvals", "view:developer", "view:organization",
      "act:payroll.create", "act:payroll.encrypt", "act:payroll.execute",
      "act:approval.decide", "act:approval.bulk",
      "act:treasury.operate", "act:treasury.budget", "act:disclosure.grant",
      "act:grants.review", "act:grants.disburse", "act:procurement.evaluate", "act:procurement.award",
      "act:agents.manage", "act:agents.operate",
      "act:org.manage", "act:org.invite", "act:security.pause", "act:developer.keys", "act:evidence.export",
    ],
    rationale: "You hold the highest-trust role: every module and every financial action is available to this account.",
  },
  "Financial controller": {
    routes: ["*"],
    perms: [
      "view:command", "view:treasury", "view:payroll", "view:grants", "view:procurement",
      "view:agents", "view:intelligence", "view:activity", "view:approvals", "view:developer", "view:organization",
      "act:payroll.create", "act:payroll.encrypt", "act:payroll.execute",
      "act:approval.decide", "act:approval.bulk",
      "act:treasury.operate", "act:treasury.budget",
      "act:grants.review", "act:grants.disburse", "act:procurement.evaluate", "act:procurement.award",
      "act:agents.operate", "act:evidence.export",
    ],
    rationale: "Controllers run day-to-day money movement and approvals. Organization-level security settings stay owner-only.",
  },
  "Payroll administrator": {
    routes: ["/command", "/payroll", "/approvals", "/activity", "/intelligence", "/organization", "/grants", "/procurement", "/agents"],
    perms: [
      "view:command", "view:payroll", "view:approvals", "view:activity", "view:intelligence",
      "view:organization", "view:grants", "view:procurement", "view:agents",
      "act:payroll.create", "act:payroll.encrypt", "act:evidence.export",
    ],
    rationale: "Payroll administrators prepare and encrypt batches. Executing settlement and officer approvals belong to approvers and controllers.",
  },
  Approver: {
    routes: ["/command", "/payroll", "/approvals", "/activity", "/intelligence", "/treasury", "/grants", "/procurement", "/organization"],
    perms: [
      "view:command", "view:payroll", "view:approvals", "view:activity", "view:intelligence",
      "view:treasury", "view:grants", "view:procurement", "view:organization",
      "act:approval.decide", "act:approval.bulk", "act:evidence.export",
    ],
    rationale: "Approvers decide on pending requests. Preparing, encrypting and executing payroll is deliberately outside this role.",
  },
  Contributor: {
    routes: ["/command", "/payroll", "/activity", "/approvals", "/intelligence"],
    perms: ["view:command", "view:payroll", "view:activity", "view:approvals", "view:intelligence"],
    rationale: "Contributors see their own workspace, public status and the audit trail. Confidential values and financial actions stay hidden.",
  },
  Auditor: {
    routes: ["/command", "/activity", "/intelligence", "/approvals", "/treasury", "/payroll", "/grants", "/procurement", "/organization"],
    perms: [
      "view:command", "view:activity", "view:intelligence", "view:approvals", "view:treasury",
      "view:payroll", "view:grants", "view:procurement", "view:organization", "act:evidence.export",
    ],
    rationale: "Auditors get read-only evidence and observability. No financial execution — ever.",
  },
  "External verifier": {
    routes: ["/activity", "/intelligence", "/approvals"],
    perms: ["view:activity", "view:intelligence", "view:approvals"],
    rationale: "External verifiers only see what a disclosure grant explicitly exposes — proof without access.",
  },
  "AI agent": {
    routes: ["/command", "/agents", "/activity"],
    perms: ["view:command", "view:agents", "view:activity", "act:agents.operate"],
    rationale: "Agents operate strictly inside their mandate envelope, behind human approval gates. Navigation is intentionally minimal.",
  },
  "Emergency security administrator": {
    routes: ["*"],
    perms: [
      "view:command", "view:treasury", "view:payroll", "view:grants", "view:procurement",
      "view:agents", "view:intelligence", "view:activity", "view:approvals", "view:organization",
      "act:security.pause", "act:disclosure.grant", "act:evidence.export", "act:approval.decide",
    ],
    rationale: "Security administrators can halt every operation instantly. Routine money movement is intentionally withheld.",
  },
};

export function can(role: Role, perm: Perm): boolean {
  return ROLE_ACCESS[role]?.perms.includes(perm) ?? false;
}

/** Route guard: a route is allowed when the role lists it, or lists ["*"]. */
export function canAccessRoute(role: Role, routePath: string): boolean {
  const access = ROLE_ACCESS[role];
  if (!access) return false;
  if (access.routes.includes("*")) return true;
  return access.routes.includes(routePath);
}

/** Which roles would unlock a given route — used to explain denials. */
export function rolesWithRoute(routePath: string): Role[] {
  return (Object.keys(ROLE_ACCESS) as Role[]).filter((r) => canAccessRoute(r, routePath));
}

export const PERM_LABELS: Record<Perm, string> = {
  "view:command": "View Command Center",
  "view:treasury": "View Treasury",
  "view:payroll": "View Payroll Studio",
  "view:grants": "View Grants",
  "view:procurement": "View Procurement",
  "view:agents": "View Agent Control Room",
  "view:intelligence": "View Privacy Observatory",
  "view:activity": "View Activity & Evidence",
  "view:approvals": "View Approvals",
  "view:developer": "View Developer",
  "view:organization": "View Organization",
  "act:payroll.create": "Create & prepare payroll batches",
  "act:payroll.encrypt": "Encrypt payroll inputs",
  "act:payroll.execute": "Execute approved settlement",
  "act:approval.decide": "Decide approval requests",
  "act:approval.bulk": "Bulk-decide the approval queue",
  "act:treasury.operate": "Create treasury operations",
  "act:treasury.budget": "Manage budgets",
  "act:disclosure.grant": "Grant time-boxed disclosures",
  "act:grants.review": "Review grant applications",
  "act:grants.disburse": "Disburse grant milestones",
  "act:procurement.evaluate": "Evaluate sealed bids",
  "act:procurement.award": "Award sealed-bid contracts",
  "act:agents.manage": "Create & revoke agents",
  "act:agents.operate": "Operate inside a mandate",
  "act:org.manage": "Manage organization settings",
  "act:org.invite": "Invite & manage members",
  "act:security.pause": "Engage emergency pause",
  "act:developer.keys": "Issue API keys & webhooks",
  "act:evidence.export": "Export evidence packs",
};
