// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeDb } from "@/lib/local/db.server";
import { readState, resetStateCache, saveState } from "./state.server";
import { emptyDB, type HospitalDB, type PatientInvoice, type Transaction } from "./model";
import { pageInvoices, pageTransactions } from "./money-read.server";

let root = "";
let old: string | undefined;
beforeEach(() => {
  closeDb();
  resetStateCache();
  old = process.env["ALRAHMA_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "alrahma-money-read-"));
  process.env["ALRAHMA_DATA_DIR"] = join(root, "data");
});
afterEach(() => {
  closeDb();
  resetStateCache();
  if (old === undefined) delete process.env["ALRAHMA_DATA_DIR"];
  else process.env["ALRAHMA_DATA_DIR"] = old;
  rmSync(root, { recursive: true, force: true });
});

const invoice = (n: number, date: string, patch: Partial<PatientInvoice> = {}): PatientInvoice => ({
  id: `inv-${n}`,
  number: `INV-${n}`,
  date,
  patientName: `مريض ${n}`,
  department: "clinics",
  items: [{ description: "كشف", qty: 1, unitPrice: 100 }],
  discount: 10,
  paymentMethod: "cash",
  createdAt: n,
  ...patch,
});

const tx = (
  n: number,
  date: string,
  kind: "in" | "out",
  amount: number,
  patch: Partial<Transaction> = {},
): Transaction => ({
  id: `tx-${n}`,
  date,
  kind,
  amount,
  department: "clinics",
  description: kind === "in" ? `تحصيل ${n}` : `مصروف ${n}`,
  receiptId: `R-${n}`,
  source: "manual",
  createdAt: n,
  ...patch,
});

async function seed(db: HospitalDB) {
  const before = await readState();
  const saved = await saveState(before.version, before.db, { ...db, auditLog: before.db.auditLog });
  expect(saved).not.toBeNull();
}

describe("money read model", () => {
  it("pages receipts and keeps every total exact", async () => {
    const db = emptyDB();
    for (let i = 1; i <= 120; i++) db.patientInvoices.push(invoice(i, "2026-11-20"));
    await seed(db);

    const first = pageInvoices({ from: "2026-11-01", to: "2026-11-30" });
    expect(first.total).toBe(120);
    expect(first.pages).toBe(3);
    expect(first.rows).toHaveLength(50);
    // discount 10 on a 100 line -> net 90, cash collected 90
    expect(first.totals.net).toBe(120 * 90);
    expect(first.totals.paid).toBe(120 * 90);
    expect(first.totals.discount).toBe(120 * 10);
    expect(first.rows[0]!.number).toBe("INV-120");

    const last = pageInvoices({ from: "2026-11-01", to: "2026-11-30", page: 2 });
    expect(last.rows).toHaveLength(20);
    const all = [
      ...first.rows,
      ...pageInvoices({ from: "2026-11-01", to: "2026-11-30", page: 1 }).rows,
      ...last.rows,
    ];
    expect(new Set(all.map((r) => r.id)).size).toBe(120);
  });

  it("filters receipts by department, date and search, and follows edits and deletes", async () => {
    const db = emptyDB();
    db.patientInvoices.push(
      invoice(1, "2026-11-01"),
      invoice(2, "2026-11-02", { department: "lab", patientName: "سارة" }),
    );
    await seed(db);
    expect(pageInvoices({ from: "2026-11-01", to: "2026-11-30", departments: ["lab"] }).total).toBe(
      1,
    );
    expect(pageInvoices({ from: "2026-11-01", to: "2026-11-30", query: "سارة" }).total).toBe(1);
    expect(pageInvoices({ from: "2026-12-01", to: "2026-12-31" }).total).toBe(0);

    const next = { ...(await readState()).db };
    next.patientInvoices = next.patientInvoices.map((i) =>
      i.id === "inv-1" ? { ...i, discount: 40 } : i,
    );
    next.patientInvoices = next.patientInvoices.filter((i) => i.id !== "inv-2");
    const before = await readState();
    await saveState(before.version, before.db, next);

    const page = pageInvoices({ from: "2026-11-01", to: "2026-11-30" });
    expect(page.total).toBe(1);
    expect(page.totals.net).toBe(60);
  });

  it("pages movements with the exact in, out and carried balance", async () => {
    const db = emptyDB();
    db.transactions.push(tx(1, "2026-10-31", "in", 500));
    db.transactions.push(tx(2, "2026-11-01", "in", 300));
    db.transactions.push(tx(3, "2026-11-02", "out", 120, { department: "pharmacy" }));
    for (let i = 4; i <= 60; i++) db.transactions.push(tx(i, "2026-11-03", "in", 10));
    await seed(db);

    const page = pageTransactions({ from: "2026-11-01", to: "2026-11-30" });
    expect(page.total).toBe(59);
    expect(page.pages).toBe(2);
    expect(page.rows).toHaveLength(50);
    expect(page.opening).toBe(500);
    expect(page.totalIn).toBe(300 + 57 * 10);
    expect(page.totalOut).toBe(120);

    expect(
      pageTransactions({ from: "2026-11-01", to: "2026-11-30", department: "pharmacy" }).totalOut,
    ).toBe(120);
    expect(pageTransactions({ from: "2026-11-01", to: "2026-11-30", kind: "out" }).total).toBe(1);
    expect(pageTransactions({ from: "2026-11-01", to: "2026-11-30", query: "مصروف" }).total).toBe(
      1,
    );
    // rows come back oldest first so a running balance reads downwards
    expect(page.rows[0]!.id).toBe("tx-2");
  });
});
