/* On-chain role hashes matching VeilOrganizationRegistry constants. */
import { keccak256, stringToBytes } from "viem";
import type { Role } from "@/lib/types";

export const ONCHAIN_ROLE_BY_ROLE: Partial<Record<Role, { name: string; hash: `0x${string}` }>> = {
  "Financial controller": { name: "VEIL_CONTROLLER", hash: keccak256(stringToBytes("VEIL_CONTROLLER")) },
  "Payroll administrator": { name: "VEIL_PAYROLL_ADMIN", hash: keccak256(stringToBytes("VEIL_PAYROLL_ADMIN")) },
  Approver: { name: "VEIL_APPROVER", hash: keccak256(stringToBytes("VEIL_APPROVER")) },
  Auditor: { name: "VEIL_AUDITOR", hash: keccak256(stringToBytes("VEIL_AUDITOR")) },
  "Emergency security administrator": { name: "VEIL_SECURITY_ADMIN", hash: keccak256(stringToBytes("VEIL_SECURITY_ADMIN")) },
};

export const ALL_ROLE_NAMES: Role[] = [
  "Organization owner",
  "Financial controller",
  "Payroll administrator",
  "Approver",
  "Contributor",
  "Auditor",
  "External verifier",
  "AI agent",
  "Emergency security administrator",
];
