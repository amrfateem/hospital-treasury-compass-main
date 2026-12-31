// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptyDB, type HospitalDB, type Transaction } from "./model";
import { expensesLedger } from "./expenses.server";

const tx = (id: string, patch: Partial<Transaction> = {}): Transaction => ({
  id,
  date: "2026-11-05",
  kind: "out",
  amount: 100,
  department: "general",
  description: `حركة ${id}`,
  receiptId: `R-${id}`,
  source: "expense",
  createdAt: 1,
  ...patch,
});

function fixture(): HospitalDB {
  const db = emptyDB();
  db.transactions.push(
    tx("a", { category: "operational", amount: 300 }),
    tx("b", { source: "payroll", amount: 200, boxId: "main" }),
    tx("c", { source: "refund", amount: 999 }),
    tx("d", { source: "opening", kind: "in", amount: 5000 }),
    tx("e", { date: "2026-10-31", amount: 50 }),
    tx("f", { department: "icu", amount: 70, paidTo: "شركة النور", boxId: "icu" }),
  );
  return db;
}

describe("expense register", () => {
  it("counts only real money out, with the chosen category or the source label", () => {
    const l = expensesLedger(fixture(), {
      period: "2026-11",
      dept: "all",
      cat: "all",
      box: "all",
      query: "",
    });
    expect(l.count).toBe(3);
    expect(l.total).toBe(570);
    const catOf = (id: string) => l.rows.find((r) => r.id === id)!.cat.label;
    expect(catOf("a")).toBeTruthy();
    expect(catOf("b")).toBe("رواتب وأجور");
    expect(l.rows.map((r) => r.id)).not.toContain("c");
  });

  it("filters by department, box and search, and groups the filtered rows", () => {
    const db = fixture();
    const icu = expensesLedger(db, {
      period: "2026-11",
      dept: "icu",
      cat: "all",
      box: "all",
      query: "",
    });
    expect(icu.rows.map((r) => r.id)).toEqual(["f"]);
    expect(icu.byDept[0]!.total).toBe(70);
    const main = expensesLedger(db, {
      period: "2026-11",
      dept: "all",
      cat: "all",
      box: "main",
      query: "",
    });
    expect(main.rows.map((r) => r.id)).toEqual(["a", "b"]);
    const search = expensesLedger(db, {
      period: "2026-11",
      dept: "all",
      cat: "all",
      box: "all",
      query: "النور",
    });
    expect(search.rows.map((r) => r.id)).toEqual(["f"]);
  });

  it("filters by payment method", () => {
    const db = fixture();
    db.transactions = db.transactions.map((t) =>
      t.id === "a" ? { ...t, method: "card" } : t.id === "f" ? { ...t, method: "transfer" } : t,
    );
    const card = expensesLedger(db, {
      period: "2026-11",
      dept: "all",
      cat: "all",
      box: "all",
      method: "card",
      query: "",
    });
    expect(card.rows.map((r) => r.id)).toEqual(["a"]);
    expect(card.total).toBe(300);
  });

  it("offers only the categories present in the period, before the other filters", () => {
    const db = fixture();
    const l = expensesLedger(db, {
      period: "2026-11",
      dept: "icu",
      cat: "all",
      box: "all",
      query: "",
    });
    expect(l.categories.length).toBeGreaterThan(l.byCat.length);
    const all = expensesLedger(db, {
      period: "all",
      dept: "all",
      cat: "all",
      box: "all",
      query: "",
    });
    expect(all.count).toBe(4); // October is included
  });
});
