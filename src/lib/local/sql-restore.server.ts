/**
 * Replacing the whole database with a file the hospital supplies — an SQL dump or a SQLite
 * database of the same structure (the "fixed data" copies). No mapping and no step in between:
 * the file is built into a separate database, checked, and only then swapped in.
 *
 * Safety rules: the current database is backed up first, the new one is validated before the old
 * one is touched, and every device is told to reload fully (a bumped `epoch`) so no cached chunk
 * from the old file can mix with the new one.
 */
import { createHash } from "node:crypto";
import { closeSync, openSync, readSync, renameSync, rmSync, statSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync as Sqlite } from "node:sqlite";
import { closeDb, dataDir, db } from "@/lib/local/db.server";
import { dbFile } from "@/lib/local/paths.server";
import { runBackup } from "@/lib/local/backup.server";
import { createSqlSplitter } from "@/lib/hospital/sql-split";

export interface RestoreSummary {
  kind: "sql" | "sqlite";
  /** Rows the person can recognize: receipts, movements and patient files in the new database. */
  invoices: number;
  movements: number;
  patients: number;
  users: number;
  bytes: number;
}

const SQLITE_HEADER = "SQLite format 3\u0000";
const BATCH_BYTES = 512 * 1024;

function isSqliteFile(path: string): boolean {
  // Sixteen bytes, not the file: these uploads arrive in hundreds of megabytes.
  const buf = Buffer.alloc(16);
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return false;
  }
  try {
    return readSync(fd, buf, 0, 16, 0) === 16 && buf.toString("latin1") === SQLITE_HEADER;
  } finally {
    closeSync(fd);
  }
}

const scratchPath = () => join(dataDir(), "restore-scratch.db");

function dropScratch() {
  for (const f of [scratchPath(), `${scratchPath()}-wal`, `${scratchPath()}-shm`]) {
    try {
      rmSync(f, { force: true });
    } catch {
      /* retried by the next restore */
    }
  }
}

/** Runs the dump into an empty scratch database, a batch of statements at a time. */
async function buildFromSql(source: string) {
  dropScratch();
  const target = new Sqlite(scratchPath());
  try {
    // A scratch file that may be thrown away needs no crash safety, and one fsync per INSERT would
    // turn a few minutes of reading into hours.
    target.exec("PRAGMA journal_mode = OFF");
    target.exec("PRAGMA synchronous = OFF");
    let batch: string[] = [];
    let bytes = 0;
    const flush = () => {
      if (!batch.length) return;
      try {
        target.exec(batch.join(";\n"));
      } catch (e) {
        throw new Error(`ملف SQL غير سليم: ${e instanceof Error ? e.message : String(e)}`);
      }
      batch = [];
      bytes = 0;
    };
    const splitter = createSqlSplitter((statement) => {
      batch.push(statement);
      bytes += statement.length;
      if (bytes >= BATCH_BYTES) flush();
    });

    const reader = await open(source, "r");
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    // Streaming decode: a read boundary can fall inside an Arabic character, and a naive
    // toString() would replace it with a broken glyph inside the data.
    const decoder = new TextDecoder("utf-8");
    let first = true;
    try {
      for (;;) {
        const { bytesRead } = await reader.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        let text = decoder.decode(buffer.subarray(0, bytesRead), { stream: true });
        if (first) {
          text = text.replace(/^\uFEFF/, "");
          first = false;
        }
        splitter.push(text);
      }
    } finally {
      await reader.close();
    }
    splitter.push(decoder.decode());
    splitter.end();
    flush();
  } finally {
    target.close();
  }
}

/** Refuses anything that is not this program's database, before the live file is touched. */
function inspect(path: string): Omit<RestoreSummary, "kind"> {
  const d = new Sqlite(path, { readOnly: true });
  try {
    const tables = new Set(
      (
        d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
      ).map((r) => r.name),
    );
    for (const needed of ["meta", "chunks", "profiles", "user_roles"]) {
      if (!tables.has(needed))
        throw new Error("الملف ليس قاعدة بيانات هذا البرنامج (جداول ناقصة).");
    }
    const count = (table: string) => {
      if (!tables.has(table)) return 0;
      return Number((d.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c);
    };
    const chunks = count("chunks");
    if (!chunks) throw new Error("الملف لا يحتوي على بيانات المستشفى.");
    const users = count("profiles");
    if (!users) throw new Error("الملف لا يحتوي على أي حساب — لن تستطيع الدخول.");
    const admins = tables.has("user_roles")
      ? Number(
          (
            d.prepare("SELECT COUNT(*) AS c FROM user_roles WHERE role = 'admin'").get() as {
              c: number;
            }
          ).c,
        )
      : 0;
    if (!admins) throw new Error("الملف لا يحتوي على حساب مدير — لن تستطيع الدخول إليه.");
    const check = d.prepare("PRAGMA quick_check").get() as Record<string, unknown> | undefined;
    const first = check ? Object.values(check)[0] : undefined;
    if (first !== "ok") throw new Error("الملف تالف — فحص قاعدة البيانات فشل.");
    const version = (
      d.prepare("SELECT value FROM meta WHERE key = 'version'").get() as
        { value?: string } | undefined
    )?.value;
    if (!version) throw new Error("الملف ناقص (لا يوجد رقم إصدار).");
    return {
      invoices: count("patient_invoices"),
      movements: count("money_transactions"),
      patients: count("patients"),
      users,
      bytes: statSync(path).size,
    };
  } finally {
    d.close();
  }
}

/**
 * Stamps the new database so every device reloads in full instead of merging chunks from the old
 * file, and lets the person who ran the restore keep their session when that account still exists.
 */
function prepareForLaunch(path: string, session: SessionRow | null) {
  const d = new Sqlite(path);
  try {
    const table = d
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sessions'")
      .get();
    d.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('epoch', ?)").run(
      String(Date.now()),
    );
    if (table && session) {
      const exists = d.prepare("SELECT 1 FROM profiles WHERE id = ?").get(session.user_id);
      if (exists) {
        d.prepare(
          "INSERT OR REPLACE INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
        ).run(
          session.token_hash,
          session.user_id,
          session.created_at,
          session.expires_at,
          Date.now(),
        );
      }
    }
    d.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    d.close();
  }
}

interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: number;
  expires_at: number;
  last_seen_at: number;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function currentSession(token: string | undefined): SessionRow | null {
  if (!token) return null;
  try {
    const row = db()
      .prepare(
        "SELECT token_hash, user_id, created_at, expires_at, last_seen_at FROM sessions WHERE token_hash = ?",
      )
      .get(hashToken(token)) as SessionRow | undefined;
    return row ?? null;
  } catch {
    return null;
  }
}

/**
 * Imports `source` (a `.sql` dump or a `.db` file) as the live database. Returns what the new
 * database holds; throws with a readable reason without touching the live file.
 */
export async function importDatabase(
  source: string,
  options: { token?: string | undefined } = {},
): Promise<RestoreSummary> {
  const session = currentSession(options.token);
  const kind = isSqliteFile(source) ? "sqlite" : "sql";
  dropScratch();
  let inspected: Omit<RestoreSummary, "kind">;
  try {
    if (kind === "sql") await buildFromSql(source);
    else {
      // A plain database file: copy it so the swap always works on one path.
      const { copyFile } = await import("node:fs/promises");
      await copyFile(source, scratchPath());
    }

    inspected = inspect(scratchPath());
    prepareForLaunch(scratchPath(), session);
  } catch (e) {
    // Close/remove a half-built scratch so a locked file never poisons the next restore.
    dropScratch();
    throw e;
  }

  // The previous database is kept by the backup system; a failed backup means nothing is replaced.
  const backup = await runBackup("before-sql-restore");
  if (!backup.ok.length) {
    dropScratch();
    throw new Error(
      backup.error
        ? `تعذّر أخذ نسخة احتياطية قبل الاستعادة (${backup.error}) — لم يتغيّر شيء.`
        : "تعذّر أخذ نسخة احتياطية قبل الاستعادة — لم يتغيّر شيء.",
    );
  }

  const live = dbFile();
  const old = `${live}.old`;
  closeDb();
  for (const f of [old, `${old}-wal`, `${old}-shm`]) {
    try {
      rmSync(f, { force: true });
    } catch {
      /* an old leftover is not important */
    }
  }
  let moved = false;
  try {
    renameSync(live, old);
    moved = true;
  } catch {
    /* first run without a live file */
  }
  for (const f of [`${live}-wal`, `${live}-shm`]) {
    try {
      rmSync(f, { force: true });
    } catch {
      /* same */
    }
  }
  try {
    renameSync(scratchPath(), live);
  } catch (e) {
    // Put the old file back: a failed swap must never leave the hospital with no database.
    if (moved) {
      try {
        renameSync(old, live);
      } catch {
        /* the backup above is the recovery path */
      }
    }
    throw new Error(`تعذّر استبدال قاعدة البيانات: ${e instanceof Error ? e.message : String(e)}`);
  }
  for (const f of [old, `${old}-wal`, `${old}-shm`]) {
    try {
      rmSync(f, { force: true });
    } catch {
      /* the backup already holds the old file */
    }
  }

  const { resetStateCache } = await import("@/lib/hospital/state.server");
  resetStateCache();
  // Opening here proves the new file runs with our code path (schema, indexes) before the UI says ok.
  db();
  return {
    kind,
    invoices: inspected.invoices,
    movements: inspected.movements,
    patients: inspected.patients,
    users: inspected.users,
    bytes: inspected.bytes,
  };
}

/** The upload itself is deleted by the route; nothing else needs it. */
