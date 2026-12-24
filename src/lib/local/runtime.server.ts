/**
 * Packaged-runtime startup: SQLite schema, mDNS name and background jobs. Dev keeps using
 * the Vite server without these.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * The bundled build can load this module twice: once for the Nitro boot plugin and once inside the
 * app's own server module. A module-level flag gave two advertisers and two backups; the guard
 * belongs to the process.
 */
type RuntimeFlag = typeof globalThis & { __alrahmaRuntimeStarted?: boolean };
let stopMdns: (() => void) | null = null;

export async function initRuntime() {
  const g = globalThis as RuntimeFlag;
  if (g.__alrahmaRuntimeStarted) return;
  g.__alrahmaRuntimeStarted = true;
  const { closeDb, dataDir, db } = await import("./db.server");
  mkdirSync(join(dataDir(), "logs"), { recursive: true });
  mkdirSync(join(dataDir(), "files"), { recursive: true });
  db();

  const port = Number(process.env["PORT"] || 80);
  const host = process.env["ALRAHMA_HOST"] || "alrahma.local";
  if (process.env["ALRAHMA_MDNS"] !== "0") {
    try {
      const { startMdns } = await import("./mdns.server");
      stopMdns = await startMdns(host, port);
    } catch (e) {
      console.error("[alrahma] mDNS failed", e);
    }
  }
  const { startBackups } = await import("./backup.server");
  // The first backup of the day reads the whole database (and copies it to every destination).
  // On a 4 GB PC with a slow USB that must not compete with the first logins, so it waits five
  // minutes; the hourly check takes over from there.
  setTimeout(() => void startBackups(), 5 * 60_000);

  // Once a day, make sure the SQL read model still agrees with the document.
  const checkMoney = async () => {
    try {
      const [{ readState }, { moneyReadModelDrift }] = await Promise.all([
        import("@/lib/hospital/state.server"),
        import("@/lib/hospital/money-reconcile.server"),
      ]);
      const { db: doc } = await readState();
      const drift = moneyReadModelDrift(doc);
      if (!drift.ok) console.error("[alrahma] money read model drift", drift);
      else console.log("[alrahma] money read model matches the document");
    } catch (e) {
      console.error("[alrahma] money read model check failed", e);
    }
  };
  setTimeout(() => void checkMoney(), 10 * 60_000);
  setInterval(() => void checkMoney(), 24 * 60 * 60_000);

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopMdns?.();
    stopMdns = null;
    try {
      closeDb();
    } catch (e) {
      console.error("[alrahma] database close failed", e);
    }
  };
  const stop = () => {
    shutdown();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.once("exit", shutdown);
}
