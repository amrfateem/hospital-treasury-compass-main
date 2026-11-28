// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptyDB, type HospitalDB, type Transaction } from "./model";
import { treasuryLedger, treasuryPeriods } from "./treasury.server";

const boxName = (id: string) =>
  ({ main: "الخزينة الرئيسية", icu: "خزنة العناية", bank: "البنك" })[id] ?? id;

const tx = (
  id: string,
  date: string,
  kind: "in" | "out",
  amount: number,
  patch: Partial<Transaction> = {},
): Transaction => ({
  id,
  date,
  kind,
  amount,
  department: "general",
  description: `حركة ${id}`,
  receiptId: `R-${id}`,
  source: "manual",
  createdAt: 1,
  ...patch,
});

function fixture(): HospitalDB {
  const db = emptyDB();
  db.transactions.push(
    tx("op", "2026-10-31", "in", 1000, { source: "opening" }),
    tx("a", "2026-11-05", "in", 200, { boxId: "main" }),
    tx("b", "2026-11-06", "out", 50, { boxId: "main" }),
    tx("c", "2026-11-07", "in", 300, { boxId: "icu" }),
  );
  db.transfers.push({
    id: "t1",
    number: "TR-1",
    date: "2026-11-08",
    from: "main",
    to: "bank",
    amount: 100,
    method: "cash",
    createdAt: 5,
  });
  return db;
}

describe("treasury ledger", () => {
  it("lists every box for the period with the carried opening and the true running balance", () => {
    const db = fixture();
    const l = treasuryLedger(
      db,
      { period: "2026-11", dept: "all", kind: "all", query: "", scope: "all" },
      boxName,
      "2026-11",
    );
    expect(l.rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(l.opening).toBe(1000);
    expect(l.rows.map((r) => r.balance)).toEqual([1200, 1150, 1450]);
    expect(l.totalIn).toBe(500);
    expect(l.totalOut).toBe(50);
    // inside the hospital a transfer cancels out, so it is not listed for "all boxes"
    expect(l.rows.some((r) => r.id === "t1")).toBe(false);
  });

  it("shows a transfer as money in or out when a single box is chosen, and keeps opening per box", () => {
    const db = fixture();
    const main = treasuryLedger(
      db,
      { period: "2026-11", dept: "all", kind: "all", query: "", scope: "main" },
      boxName,
      "2026-11",
    );
    expect(main.rows.map((r) => r.id)).toEqual(["a", "b", "t1"]);
    expect(main.rows.at(-1)!.kind).toBe("out");
    expect(main.rows.at(-1)!.transfer?.to).toBe("bank");
    expect(main.totalOut).toBe(150);
    expect(main.rows.at(-1)!.balance).toBe(1050);
    // the opening row has no box id, so it belongs to the main treasury
    expect(main.opening).toBe(1000);
    const bank = treasuryLedger(
      db,
      { period: "2026-11", dept: "all", kind: "all", query: "", scope: "bank" },
      boxName,
      "2026-11",
    );
    expect(bank.rows.map((r) => r.id)).toEqual(["t1"]);
    expect(bank.rows[0]!.kind).toBe("in");
    expect(bank.rows[0]!.balance).toBe(100);
  });

  it("filters by kind, department and the Arabic-folded search", () => {
    const db = fixture();
    const out = treasuryLedger(
      db,
      { period: "2026-11", dept: "all", kind: "out", query: "", scope: "all" },
      boxName,
      "2026-11",
    );
    expect(out.rows.map((r) => r.id)).toEqual(["b"]);
    const search = treasuryLedger(
      db,
      { period: "2026-11", dept: "all", kind: "all", query: "حركه c", scope: "all" },
      boxName,
      "2026-11",
    );
    expect(search.rows.map((r) => r.id)).toEqual(["c"]);
    expect(treasuryPeriods(db, "2026-11")[0]).toBe("2026-11");
  });
});
