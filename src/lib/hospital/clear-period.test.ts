import { describe, expect, it } from "vitest";
import { clearPeriod, dayOf, previewClear } from "./clear-period";
import { emptyDB, type HospitalDB, type PatientInvoice, type Transaction } from "./model";

const tx = (id: string, date: string, amount: number): Transaction =>
  ({
    id,
    date,
    kind: "in",
    department: "general",
    description: id,
    amount,
    createdAt: 1,
  }) as Transaction;

const invoice = (id: string, date: string, total: number): PatientInvoice =>
  ({
    id,
    date,
    number: id,
    patientName: "مريض",
    department: "general",
    discount: 0,
    items: [{ description: "خدمة", qty: 1, unitPrice: total, kind: "procedure" }],
  }) as unknown as PatientInvoice;

function sample(): HospitalDB {
  const db = emptyDB();
  db.departments = [...db.departments];
  db.transactions = [
    tx("t1", "2026-11-01", 100),
    tx("t2", "2026-11-05", 200),
    tx("t3", "2026-12-01", 300),
  ];
  db.patientInvoices = [invoice("i1", "2026-11-04", 150), invoice("i2", "2026-10-01", 250)];
  db.reviews = {
    t1: { status: "approved", at: 1 },
    t3: { status: "pending", at: 2 },
  } as unknown as HospitalDB["reviews"];
  db.payrollPostings = ["2026-10", "2026-12"];
  return db;
}

describe("dayOf", () => {
  it("reads a day, a timestamp and nothing at all", () => {
    expect(dayOf({ date: "2026-11-05" })).toBe("2026-11-05");
    expect(dayOf({ createdAt: Date.parse("2026-11-05T10:00:00Z") })).toBe("2026-11-05");
    expect(dayOf({ openedAt: Date.parse("2026-11-05T22:30:00Z") })).toBe("2026-11-06");
    expect(dayOf({})).toBeNull();
  });
});

describe("clearPeriod", () => {
  it("removes only records inside the range", () => {
    const { db, summary } = clearPeriod(sample(), { from: "2026-11-01", to: "2026-11-30" });
    expect(db.transactions.map((t) => t.id)).toEqual(["t3"]);
    expect(db.patientInvoices.map((i) => i.id)).toEqual(["i2"]);
    expect(summary.count).toBe(4); // 3 records + the review flag of t1
    expect(summary.amount).toBe(450); // 100 + 200 + 150
  });

  it("keeps master data untouched", () => {
    const before = sample();
    const { db } = clearPeriod(before, { from: "2026-01-01", to: "2026-12-31" });
    expect(db.departments).toEqual(before.departments);
    expect(db.settings).toEqual(before.settings);
  });

  it("drops review flags of the receipts it removed and keeps the others", () => {
    const { db } = clearPeriod(sample(), { from: "2026-11-01", to: "2026-11-30" });
    expect(Object.keys(db.reviews)).toEqual(["t3"]);
  });

  it("removes a payroll posting only when its whole month is inside the range", () => {
    expect(
      clearPeriod(sample(), { from: "2026-10-01", to: "2026-10-31" }).db.payrollPostings,
    ).toEqual(["2026-12"]);
    expect(
      clearPeriod(sample(), { from: "2026-10-05", to: "2026-10-20" }).db.payrollPostings,
    ).toEqual(["2026-10", "2026-12"]);
  });

  it("previews the same list it removes", () => {
    const db = sample();
    const preview = previewClear(db, { from: "2026-11-01", to: "2026-11-30" });
    const { summary } = clearPeriod(db, { from: "2026-11-01", to: "2026-11-30" });
    expect(preview).toEqual(summary);
    expect(preview.groups.map((g) => g.label)).toContain("فواتير المرضى");
  });

  it("reports nothing for an empty range and leaves the document identical", () => {
    const db = sample();
    const { db: same, summary } = clearPeriod(db, { from: "2025-01-01", to: "2025-01-31" });
    expect(summary.count).toBe(0);
    expect(same.transactions).toBe(db.transactions);
  });
});
