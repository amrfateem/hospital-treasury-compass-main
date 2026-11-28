// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { all, closeDb, get, run } from "@/lib/local/db.server";
import { dbFile } from "@/lib/local/paths.server";
import { readState, resetStateCache, saveState } from "@/lib/hospital/state.server";
import { emptyDB, type Transaction } from "@/lib/hospital/model";
import { importDatabase } from "./sql-restore.server";

const backupState = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/local/backup.server", () => ({
  runBackup: async () =>
    backupState.ok
      ? { ok: ["test-backup"], failed: [], error: null }
      : { ok: [], failed: [{ dir: "test", error: "disk full" }], error: "disk full" },
}));

let root = "";
let oldData: string | undefined;

const tx = (id: string, date: string): Transaction =>
  ({
    id,
    date,
    kind: "in",
    department: "general",
    description: id,
    amount: 10,
    receiptId: "",
    source: "manual",
    createdAt: 1,
  }) as Transaction;

/** A faithful `.dump` of a database: schema plus every row, the way the hospital would send it. */
function dumpSql(path: string): string {
  const d = new DatabaseSync(path, { readOnly: true });
  try {
    const out: string[] = ["BEGIN TRANSACTION;"];
    const objects = d
      .prepare(
        "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'",
      )
      .all() as { type: string; name: string; sql: string }[];
    for (const o of objects) out.push(`${o.sql};`);
    for (const t of objects.filter((o) => o.type === "table")) {
      const rows = d.prepare(`SELECT * FROM "${t.name}"`).all() as Record<string, unknown>[];
      for (const row of rows) {
        const cols = Object.keys(row)
          .map((c) => `"${c}"`)
          .join(", ");
        const values = Object.values(row)
          .map((v) => {
            if (v === null || v === undefined) return "NULL";
            if (typeof v === "number" || typeof v === "bigint") return String(v);
            return `'${String(v).replace(/'/g, "''")}'`;
          })
          .join(", ");
        out.push(`INSERT INTO "${t.name}" (${cols}) VALUES (${values});`);
      }
    }
    out.push("COMMIT;");
    return out.join("\n");
  } finally {
    d.close();
  }
}

/** A copy of the live database with one extra movement, as the "fixed data" file would be. */
function fixedCopy(): string {
  closeDb();
  const source = join(root, "source.db");
  copyFileSync(dbFile(), source);
  const src = new DatabaseSync(source);
  try {
    const row = src.prepare("SELECT data FROM chunks WHERE key = 'transactions@2026-11'").get() as {
      data: string;
    };
    const list = JSON.parse(row.data) as Transaction[];
    list.push(tx("imported-2", "2026-12-01"));
    src
      .prepare("UPDATE chunks SET data = ?, version = 5 WHERE key = 'transactions@2026-11'")
      .run(JSON.stringify(list));
  } finally {
    src.close();
  }
  return source;
}

beforeEach(async () => {
  closeDb();
  resetStateCache();
  oldData = process.env["ALRAHMA_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "sql-restore-"));
  process.env["ALRAHMA_DATA_DIR"] = join(root, "app", "data");
  const empty = emptyDB();
  await saveState(0, empty, { ...empty, transactions: [tx("live-1", "2026-11-05")] });
  run(
    "INSERT INTO profiles (id, username, full_name, active, password_hash, created_at) VALUES ('u-1','dev','مدير النظام',1,'x','2026-01-01')",
  );
  run("INSERT INTO user_roles (user_id, role) VALUES ('u-1','admin')");
  run(
    "INSERT INTO patients (id, mrn, full_name, created_at, updated_at) VALUES ('p-1','MRN-1','مريض','2026-11-01T08:00:00.000Z','2026-11-01T08:00:00.000Z')",
  );
});

afterEach(() => {
  closeDb();
  resetStateCache();
  rmSync(root, { recursive: true, force: true });
  if (oldData === undefined) delete process.env["ALRAHMA_DATA_DIR"];
  else process.env["ALRAHMA_DATA_DIR"] = oldData;
});

describe("restoring a database file", () => {
  it("takes a .sql dump of the same structure and serves it as the live database", async () => {
    const sqlPath = join(root, "fixed.sql");
    writeFileSync(sqlPath, dumpSql(fixedCopy()), "utf8");

    const summary = await importDatabase(sqlPath, {});
    expect(summary.kind).toBe("sql");
    expect(summary.patients).toBe(1);
    const { db: state, version } = await readState();
    expect(state.transactions.map((t) => t.id)).toEqual(["live-1", "imported-2"]);
    expect(version).toBeGreaterThan(0);
    expect(
      get<{ value: string }>("SELECT value FROM meta WHERE key = 'epoch'")?.value,
    ).toBeTruthy();
  });

  it("takes a plain .db file too", async () => {
    const summary = await importDatabase(fixedCopy(), {});
    expect(summary.kind).toBe("sqlite");
    expect((await readState()).db.transactions.map((t) => t.id)).toEqual(["live-1", "imported-2"]);
  });

  it("refuses a file that is not this program's database and keeps the live data", async () => {
    const sqlPath = join(root, "wrong.sql");
    writeFileSync(
      sqlPath,
      "CREATE TABLE something (x TEXT);\nINSERT INTO something VALUES ('a');\n",
      "utf8",
    );
    await expect(importDatabase(sqlPath, {})).rejects.toThrow("ليس قاعدة بيانات هذا البرنامج");
    expect((await readState()).db.transactions.map((t) => t.id)).toEqual(["live-1"]);
  });

  it("refuses a database with no admin account, so it can never lock the hospital out", async () => {
    const sqlPath = join(root, "noadmin.sql");
    writeFileSync(
      sqlPath,
      dumpSql(fixedCopy()).replace(/INSERT INTO "user_roles" .*;\n?/g, ""),
      "utf8",
    );
    await expect(importDatabase(sqlPath, {})).rejects.toThrow("حساب");
    expect((await readState()).db.transactions.map((t) => t.id)).toEqual(["live-1"]);
  });

  it("changes nothing when the pre-restore backup fails", async () => {
    const sqlPath = join(root, "ok.sql");
    writeFileSync(sqlPath, dumpSql(fixedCopy()), "utf8");
    backupState.ok = false;
    try {
      await expect(importDatabase(sqlPath, {})).rejects.toThrow("احتياطية");
      expect((await readState()).db.transactions.map((t) => t.id)).toEqual(["live-1"]);
    } finally {
      backupState.ok = true;
    }
  });
});
