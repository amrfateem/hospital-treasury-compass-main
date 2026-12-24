// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeDb, run } from "@/lib/local/db.server";
import { readState, resetStateCache, saveState } from "./state.server";
import { emptyDB, type PatientInvoice, type Transaction } from "./model";
import { moneyReadModelDrift } from "./money-reconcile.server";
import { snapshotBelongsToOther } from "@/lib/local/backup.server";

let root = "";
let old: string | undefined;
beforeEach(() => {
  closeDb();
  resetStateCache();
  old = process.env["ALRAHMA_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "alrahma-reconcile-"));
  process.env["ALRAHMA_DATA_DIR"] = join(root, "data");
});
afterEach(() => {
  closeDb();
  resetStateCache();
  if (old === undefined) delete process.env["ALRAHMA_DATA_DIR"];
  else process.env["ALRAHMA_DATA_DIR"] = old;
  rmSync(root, { recursive: true, force: true });
});

const invoice = (id: string, date: string): PatientInvoice => ({
  id,
  number: `INV-${id}`,
  date,
  patientName: "مريض",
  department: "clinics",
  items: [{ description: "كشف", qty: 1, unitPrice: 100 }],
  discount: 0,
  paymentMethod: "cash",
  createdAt: 1,
});
const tx = (id: string, kind: "in" | "out", amount: number): Transaction => ({
  id,
  date: "2026-11-20",
  kind,
  amount,
  department: "clinics",
  description: "حركة",
  receiptId: `R-${id}`,
  source: "manual",
  createdAt: 1,
});

describe("money read model reconciliation", () => {
  it("reports a match right after a save and drift after the tables are tampered with", async () => {
    const empty = await readState();
    const doc = {
      ...empty.db,
      patientInvoices: [
        ...empty.db.patientInvoices,
        invoice("a", "2026-11-20"),
        invoice("b", "2026-11-21"),
      ],
      transactions: [...empty.db.transactions, tx("t1", "in", 200), tx("t2", "out", 50)],
    };
    const saved = await saveState(empty.version, empty.db, doc);
    expect(saved).not.toBeNull();

    const after = await readState();
    expect(moneyReadModelDrift(after.db)).toMatchObject({ ok: true });

    run("DELETE FROM patient_invoices WHERE id = ?", "b");
    const drifted = moneyReadModelDrift(after.db);
    expect(drifted.ok).toBe(false);
    expect(drifted.invoices).toEqual({ doc: 2, sql: 1 });
  });

  it("removes a SQL row when one id is replaced by another at the same length", async () => {
    const first = await readState();
    const withAB = {
      ...first.db,
      patientInvoices: [
        ...first.db.patientInvoices,
        invoice("a", "2026-11-20"),
        invoice("b", "2026-11-21"),
      ],
    };
    const saved = await saveState(first.version, first.db, withAB);
    expect(saved).not.toBeNull();
    const second = await readState();
    const b = second.db.patientInvoices.find((i) => i.id === "b")!;
    const withBC = { ...second.db, patientInvoices: [b, invoice("c", "2026-11-22")] };
    const saved2 = await saveState(second.version, second.db, withBC);
    expect(saved2).not.toBeNull();
    const after = await readState();
    expect(moneyReadModelDrift(after.db)).toMatchObject({ ok: true });
    expect(after.db.patientInvoices.map((i) => i.id).sort()).toEqual(["b", "c"]);
  });

  it("treats a shared-folder snapshot from another installation as foreign", async () => {
    const dir = join(root, "backups", "db");
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "hospital-2026-11-20-0900.json"), JSON.stringify({ install: "other" }));
    writeFileSync(join(dir, "hospital-2026-11-21-0900.json"), JSON.stringify({ install: "mine" }));
    writeFileSync(join(dir, "hospital-2026-11-22-0900.json"), JSON.stringify({ schema: "1" }));
    expect(snapshotBelongsToOther("hospital-2026-11-20-0900.db", dir, "mine")).toBe(true);
    expect(snapshotBelongsToOther("hospital-2026-11-21-0900.db", dir, "mine")).toBe(false);
    // A snapshot written before this change has no install field; it must not block pruning.
    expect(snapshotBelongsToOther("hospital-2026-11-22-0900.db", dir, "mine")).toBe(false);
  });
});
