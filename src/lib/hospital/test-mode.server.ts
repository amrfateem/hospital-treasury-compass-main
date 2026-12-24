/**
 * Test mode: the server switches to a copy of the database, so everything typed while it is on is
 * thrown away at the end and the real file never changes.
 *
 * Safety rules: the copy is made through SQLite's consistent backup API while the live database
 * stays open (so no request can slip in between "closed" and "test"), the flag is written only
 * after the copy is complete, and on the way out the flag says "live" before the copy is deleted.
 * The copy gets a distinct epoch so a device that cached test data can never merge it into live
 * data when the versions happen to meet.
 */
import type { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { closeDb, dataDir, db } from "@/lib/local/db.server";
import { isTestMode, setTestMode } from "@/lib/local/paths.server";

const live = () => join(dataDir(), "hospital.db");
const sandbox = () => join(dataDir(), "test.db");

function dropSandbox() {
  for (const f of [sandbox(), `${sandbox()}-wal`, `${sandbox()}-shm`]) {
    try {
      rmSync(f, { force: true });
    } catch {
      /* a locked leftover is retried on the next switch */
    }
  }
  try {
    rmSync(join(dataDir(), "files-test"), { recursive: true, force: true });
  } catch {
    /* same */
  }
}

// Loaded at runtime: the preview build stubs node:sqlite without `backup`.
type SqliteBackup = (db: DatabaseSync, path: string) => Promise<number>;
function sqliteBackup(source: DatabaseSync, path: string) {
  const mod = process.getBuiltinModule("node:sqlite") as { backup: SqliteBackup };
  return mod.backup(source, path);
}

function stampTestEpoch() {
  const Sqlite = process.getBuiltinModule("node:sqlite")!.DatabaseSync as typeof DatabaseSync;
  const d = new Sqlite(sandbox());
  try {
    d.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('epoch', ?)").run(
      `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    );
  } finally {
    d.close();
  }
}

/** Copies the live database and starts serving from the copy. */
export async function enterTestMode() {
  if (isTestMode()) return;
  if (!existsSync(live())) throw new Error("لا توجد قاعدة بيانات بعد.");
  const { resetStateCache } = await import("@/lib/hospital/state.server");
  mkdirSync(dataDir(), { recursive: true });
  dropSandbox();
  // Asynchronous snapshot: a 500 MB copy off a USB must not freeze the network, and the live
  // connection stays open so a concurrent request cannot reopen the live DB after the switch.
  await sqliteBackup(db(), sandbox());
  stampTestEpoch();
  closeDb();
  setTestMode(true);
  resetStateCache();
}

/** Back to the live database, and the copy (with everything typed in it) is deleted. */
export async function exitTestMode() {
  if (!isTestMode()) return;
  const { resetStateCache } = await import("@/lib/hospital/state.server");
  closeDb();
  setTestMode(false);
  dropSandbox();
  resetStateCache();
}

/** Switches both ways; the caller checks the role. */
export async function switchTestMode(on: boolean) {
  if (on === isTestMode()) return;
  await (on ? enterTestMode() : exitTestMode());
}
