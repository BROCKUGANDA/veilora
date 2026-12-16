import { DEPLOYMENT } from "./chain/deployment";

export type AppMode = "sandbox" | "live";

/** Build-time mode selector. Sandbox is always the safe default; live requires a deployed manifest. */
export const APP_MODE: AppMode = process.env.NEXT_PUBLIC_VEILORA_MODE === "live" ? "live" : "sandbox";
export const DEPLOYED = DEPLOYMENT.status === "deployed";
export const LIVE_REQUESTED = APP_MODE === "live";
export const IS_LIVE = LIVE_REQUESTED && DEPLOYED;
