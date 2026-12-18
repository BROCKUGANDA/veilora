/* Consistent SQLite backup via VACUUM INTO.
   Usage: node scripts/backup-db.mjs [sourceDb] [destinationDb]
   Defaults: $VEILORA_DB_PATH (or ./.data/veilora.db) -> ./.data/backups/veilora-<timestamp>.db
   Safe to run while the server is up; refuses to overwrite an existing destination. */
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const src = process.argv[2] || process.env.VEILORA_DB_PATH || path.join(process.cwd(), ".data", "veilora.db");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dest = process.argv[3] || path.join(path.dirname(src), "backups", `veilora-${stamp}.db`);

if (!existsSync(src)) {
  console.error(`Source database not found: ${src}`);
  process.exit(1);
}
if (existsSync(dest)) {
  console.error(`Destination already exists (refusing to overwrite): ${dest}`);
  process.exit(1);
}
mkdirSync(path.dirname(dest), { recursive: true });

const db = new DatabaseSync(src, { readOnly: true });
try {
  const integrity = db.prepare("PRAGMA integrity_check").get();
  const value = integrity ? String(Object.values(integrity)[0]) : "";
  if (value !== "ok") {
    console.error(`Integrity check failed for ${src}: ${value}`);
    process.exit(1);
  }
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
} finally {
  db.close();
}
console.log(`Backup written: ${dest}`);
