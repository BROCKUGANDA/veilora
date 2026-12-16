import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/**
 * Deploys the full VEILORA contract suite and wires module permissions.
 * Deploy with: npx hardhat ignition deploy --profile production --network bscTestnet ignition/modules/Veilora.ts
 */
export default buildModule("VeiloraModule", (m) => {
  const token = m.contract("VeilConfidentialToken");
  const registry = m.contract("VeilOrganizationRegistry");
  const policyEngine = m.contract("VeilPolicyEngine", [registry]);
  const approvalManager = m.contract("VeilApprovalManager", [registry]);
  const auditRegistry = m.contract("VeilAuditRegistry");

  const treasury = m.contract("VeilConfidentialTreasury", [
    token,
    registry,
    policyEngine,
    approvalManager,
    auditRegistry,
  ]);
  const payroll = m.contract("VeilPayrollManager", [
    registry,
    policyEngine,
    approvalManager,
    auditRegistry,
    treasury,
  ]);
  const grant = m.contract("VeilGrantManager", [
    registry,
    policyEngine,
    approvalManager,
    auditRegistry,
    treasury,
  ]);
  const procurement = m.contract("VeilProcurementManager", [registry, auditRegistry]);
  const policyGuard = m.contract("VeilPolicyGuard", [registry, auditRegistry]);

  // token: treasury is the only module allowed to move balances through confidentialTransferFrom.
  m.call(token, "setModule", [treasury, true], { id: "tokenSetModuleTreasury" });
  // treasury: payroll and grants may release funds held by the treasury.
  m.call(treasury, "setSpender", [payroll, true], { id: "treasurySetSpenderPayroll" });
  m.call(treasury, "setSpender", [grant, true], { id: "treasurySetSpenderGrant" });
  // approvals: settlement modules may open approval requests.
  m.call(approvalManager, "setModule", [payroll, true], { id: "approvalSetModulePayroll" });
  m.call(approvalManager, "setModule", [grant, true], { id: "approvalSetModuleGrant" });
  m.call(approvalManager, "setModule", [treasury, true], { id: "approvalSetModuleTreasury" });
  // audit: modules may append evidence.
  m.call(auditRegistry, "setWriter", [payroll, true], { id: "auditSetWriterPayroll" });
  m.call(auditRegistry, "setWriter", [grant, true], { id: "auditSetWriterGrant" });
  m.call(auditRegistry, "setWriter", [treasury, true], { id: "auditSetWriterTreasury" });
  m.call(auditRegistry, "setWriter", [procurement, true], { id: "auditSetWriterProcurement" });
  m.call(auditRegistry, "setWriter", [policyGuard, true], { id: "auditSetWriterPolicyGuard" });

  return { token, registry, policyEngine, approvalManager, auditRegistry, treasury, payroll, grant, procurement, policyGuard };
});
