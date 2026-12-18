/* SQLite connection manager backed by Node's built-in node:sqlite (zero native dependencies). */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_SQL } from "./schema";

declare global {
  var __veiloraDb: DatabaseSync | undefined;
  var __veiloraDbPath: string | undefined;
}

function defaultDbPath(): string {
  return process.env.VEILORA_DB_PATH ?? path.join(process.cwd(), ".data", "veilora.db");
}

function open(pathName: string): DatabaseSync {
  if (pathName !== ":memory:") {
    mkdirSync(path.dirname(pathName), { recursive: true });
  }
  const db = new DatabaseSync(pathName);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = FULL;");
  db.exec(SCHEMA_SQL);
  return db;
}

export function getDb(): DatabaseSync {
  const wanted = defaultDbPath();
  if (globalThis.__veiloraDb && globalThis.__veiloraDbPath === wanted) return globalThis.__veiloraDb;
  try {
    globalThis.__veiloraDb?.close();
  } catch {
    /* already closed */
  }
  globalThis.__veiloraDb = open(wanted);
  globalThis.__veiloraDbPath = wanted;
  return globalThis.__veiloraDb;
}

/** Test helper: switch to an isolated database path (use ":memory:") and reset schema. */
export function resetDbForTests(pathName = ":memory:"): DatabaseSync {
  try {
    globalThis.__veiloraDb?.close();
  } catch {
    /* ignore */
  }
  // Pin the env override so getDb() resolves to the isolated test database.
  process.env.VEILORA_DB_PATH = pathName;
  const db = open(pathName);
  globalThis.__veiloraDb = db;
  globalThis.__veiloraDbPath = pathName;
  return db;
}

/** Run PRAGMA integrity_check; returns "ok" or the first reported problem. */
export function checkDbIntegrity(): string {
  const row = getDb().prepare("PRAGMA integrity_check").get() as Record<string, unknown> | undefined;
  const value = row ? String(Object.values(row)[0] ?? "") : "";
  return value || "ok";
}

/** Checkpoint the WAL so all committed frames are folded into the main database file. */
export function checkpointDb(): void {
  getDb().exec("PRAGMA wal_checkpoint(TRUNCATE);");
}

/**
 * Consistent online backup via VACUUM INTO (safe while the server is running).
 * The destination must not already exist (SQLite refuses to overwrite).
 */
export function backupDbTo(destination: string): string {
  if (pathNameIsMemory(destination)) throw new Error("backup destination must be a file path");
  mkdirSync(path.dirname(path.resolve(destination)), { recursive: true });
  const escaped = destination.replace(/'/g, "''");
  checkpointDb();
  getDb().exec(`VACUUM INTO '${escaped}'`);
  return destination;
}

function pathNameIsMemory(p: string): boolean {
  return p === ":memory:" || p.startsWith("file::memory:");
}

export function closeDb(): void {
  try {
    globalThis.__veiloraDb?.close();
  } catch {
    /* ignore */
  }
  globalThis.__veiloraDb = undefined;
  globalThis.__veiloraDbPath = undefined;
}
