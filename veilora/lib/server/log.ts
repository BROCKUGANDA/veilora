/* Structured server logging. Never logs request bodies, plaintext amounts, secrets or keys. */
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogFields {
  reqId?: string;
  route?: string;
  orgId?: string;
  msg: string;
  [key: string]: unknown;
}

export function log(level: LogLevel, fields: LogFields): void {
  const line = JSON.stringify({ level, ts: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
