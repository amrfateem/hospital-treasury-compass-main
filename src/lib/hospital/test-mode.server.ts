/**
 * Test mode: the server switches to a copy of the database, so everything typed while it is on is
 * thrown away at the end and the real file never changes.
 *
 * Order matters on both sides: the copy is complete before the flag says "test", and the flag
 * says "live" before the copy is deleted — a crash in between can then only leave a stray file,
 * never an empty database where the hospital's data should be.
 */
import { copyFile } from "node:fs/promises";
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

/** Copies the live database and starts serving from the copy. */
export async function enterTestMode() {
  if (isTestMode()) return;
  if (!existsSync(live())) throw new Error("لا توجد قاعدة بيانات بعد.");
  // One flush, so the copy is the file as it stands right now, including the write-ahead log.
  try {
    db().exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch {
    /* checkpoint is best effort; the copy still reflects the last committed save */
  }
  closeDb();
  dropSandbox();
  mkdirSync(dataDir(), { recursive: true });
  // Asynchronous: a 500 MB copy off a USB would freeze every other device on the network.
  await copyFile(live(), sandbox());
  setTestMode(true);
  await resetCache();
}

/** Back to the live database, and the copy (with everything typed in it) is deleted. */
export async function exitTestMode() {
  if (!isTestMode()) return;
  closeDb();
  setTestMode(false);
  dropSandbox();
  await resetCache();
}

async function resetCache() {
  const { resetStateCache } = await import("@/lib/hospital/state.server");
  resetStateCache();
}

/** Switches both ways; the caller checks the role. */
export async function switchTestMode(on: boolean) {
  if (on === isTestMode()) return;
  await (on ? enterTestMode() : exitTestMode());
}
