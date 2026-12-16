/* Deployment manifest + chain configuration shared by client and server. */
import raw from "../../contracts/deployments/bscTestnet.json";

export type ContractName =
  | "VeilConfidentialToken"
  | "VeilOrganizationRegistry"
  | "VeilPolicyEngine"
  | "VeilApprovalManager"
  | "VeilAuditRegistry"
  | "VeilConfidentialTreasury"
  | "VeilPayrollManager"
  | "VeilGrantManager"
  | "VeilProcurementManager"
  | "VeilPolicyGuard";

export interface DeploymentManifest {
  status: "undeployed" | "deployed";
  chainId: number;
  deployedAt?: string;
  deployer?: string;
  blockNumber?: string;
  contracts: Partial<Record<ContractName, `0x${string}`>>;
}

export const DEPLOYMENT: DeploymentManifest = raw as DeploymentManifest;

export const BSC_TESTNET_CHAIN_ID = 97;
export const BSC_EXPLORER_TX = "https://testnet.bscscan.com/tx/";
export const BSC_EXPLORER_ADDRESS = "https://testnet.bscscan.com/address/";

export const PUBLIC_RPC_URL =
  process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL || "https://bsc-testnet.bnbchain.org";
export const SERVER_RPC_URL = process.env.BSC_TESTNET_RPC_URL || PUBLIC_RPC_URL;
