// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { all, closeDb, get, run } from "@/lib/local/db.server";
import { readState, resetStateCache, saveState } from "@/lib/hospital/state.server";
import { emptyDB, type Transaction } from "@/lib/hospital/model";
import type { Me } from "@/lib/hospital/me";
import { applyPeriodClear, previewPeriodClear } from "./clear-period.server";

// The backup itself is covered by backup.test.ts; a real snapshot in every test is I/O-bound.
const backupState = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/local/backup.server", () => ({
  runBackup: async () =>
    backupState.ok
      ? { ok: ["test-backup"], failed: [], error: null }
      : { ok: [], failed: [{ dir: "test", error: "disk full" }], error: "disk full" },
}));

const me = { id: "u-owner", name: "المدير", role: "admin" } as Me;
const range = { from: "2026-11-01", to: "2026-11-30" };
let root = "";
let oldData: string | undefined;

const tx = (id: string, date: string, amount: number): Transaction =>
  ({
    id,
    date,
    kind: "in",
    department: "general",
    description: id,
    amount,
    receiptId: "",
    source: "manual",
    createdAt: 1,
  }) as Transaction;

beforeEach(async () => {
  closeDb();
  resetStateCache();
  oldData = process.env["ALRAHMA_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "clear-period-"));
  process.env["ALRAHMA_DATA_DIR"] = join(root, "app", "data");
  const empty = emptyDB();
  // One movement and one visit inside November, one of each in February.
  await saveState(0, empty, {
    ...empty,
    transactions: [tx("t-nov", "2026-11-05", 100), tx("t-feb", "2026-02-05", 900)],
  });
  run(
    "INSERT INTO patients (id, mrn, full_name, created_at, updated_at) VALUES ('p-nov','MRN-1','مريض نوفمبر','2026-11-03T09:00:00.000Z','2026-11-03T09:00:00.000Z')",
  );
  run(
    "INSERT INTO patients (id, mrn, full_name, created_at, updated_at) VALUES ('p-feb','MRN-2','مريض فبراير','2026-02-03T09:00:00.000Z','2026-02-03T09:00:00.000Z')",
  );
  run(
    "INSERT INTO medical_visits (id, patient_id, visit_date, created_at) VALUES ('v-nov','p-nov','2026-11-03','2026-11-03')",
  );
  run(
    "INSERT INTO medical_visits (id, patient_id, visit_date, created_at) VALUES ('v-feb','p-feb','2026-02-03','2026-02-03')",
  );
});

afterEach(() => {
  closeDb();
  resetStateCache();
  rmSync(root, { recursive: true, force: true });
  if (oldData === undefined) delete process.env["ALRAHMA_DATA_DIR"];
  else process.env["ALRAHMA_DATA_DIR"] = oldData;
});

describe("clearing a period on the server", () => {
  it("previews exactly what the clear removes, document and SQL alike", async () => {
    const preview = await previewPeriodClear(range);
    expect(preview.count).toBe(3); // one movement, one patient, one visit
    expect(preview.closedYear).toBeNull();
    const names = preview.groups.map((g) => g.name);
    expect(names).toContain("patients");
    expect(names).toContain("medical_visits");
  });

  it("removes the November records and keeps February", async () => {
    const result = await applyPeriodClear(me, range);
    const { db } = await readState();
    expect(db.transactions.map((t) => t.id)).toEqual(["t-feb"]);
    expect(all("SELECT id FROM patients").map((r) => (r as { id: string }).id)).toEqual(["p-feb"]);
    expect(all("SELECT id FROM medical_visits").map((r) => (r as { id: string }).id)).toEqual([
      "v-feb",
    ]);
    expect(result.summary.count).toBe(3);
    expect(result.summary.amount).toBe(100);
  });

  it("includes dependent rows cascaded with a deleted patient, even outside the range", async () => {
    run(
      "INSERT INTO medical_visits (id, patient_id, visit_date, created_at) VALUES ('v-nov-later','p-nov','2027-01-05','2027-01-05')",
    );
    const preview = await previewPeriodClear(range);
    expect(preview.count).toBe(4);
    const result = await applyPeriodClear(me, range);
    expect(result.summary.count).toBe(4);
    expect(all("SELECT id FROM medical_visits").map((r) => (r as { id: string }).id)).toEqual([
      "v-feb",
    ]);
  });

  it("keeps the trail: an audit row for the clear and a file of what was deleted", async () => {
    const result = await applyPeriodClear(me, range);
    const { db } = await readState();
    expect(db.auditLog.at(-1)?.op).toBe("clearPeriod");
    expect(get("SELECT id FROM audit_log WHERE op = 'clearPeriod'")).toBeTruthy();
    expect(result.removedFile && existsSync(result.removedFile)).toBe(true);
  });

  it("refuses a range that touches a closed fiscal year", async () => {
    const { db, version } = await readState();
    await saveState(version, db, {
      ...db,
      fiscalYears: [{ year: 2026, status: "closed" } as (typeof db.fiscalYears)[number]],
    });
    await expect(applyPeriodClear(me, range)).rejects.toThrow("مقفلة");
  });

  it("changes nothing when the pre-clear backup fails", async () => {
    backupState.ok = false;
    try {
      await expect(applyPeriodClear(me, range)).rejects.toThrow("نسخة احتياطية");
      expect(all("SELECT id FROM patients").length).toBe(2);
    } finally {
      backupState.ok = true;
    }
  });

  it("refuses an empty period instead of touching anything", async () => {
    await expect(applyPeriodClear(me, { from: "2024-01-01", to: "2024-01-31" })).rejects.toThrow(
      "لا توجد بيانات",
    );
  });
});
