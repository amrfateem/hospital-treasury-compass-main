// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptyDB, type HospitalDB, type PatientInvoice } from "./model";
import { receiptsRegister } from "./receipts.server";
import { dayPages } from "./paging";

const inv = (id: string, date: string, patch: Partial<PatientInvoice> = {}): PatientInvoice =>
  ({
    id,
    number: `INV-${id}`,
    date,
    createdAt: 1,
    patientName: "مريض",
    department: "lab",
    boxId: "main",
    method: "cash",
    discount: 0,
    items: [{ id: `${id}-1`, description: `خدمة ${id}`, qty: 1, unitPrice: 100, discount: 0 }],
    ...patch,
  }) as PatientInvoice;

function fixture(): HospitalDB {
  const db = emptyDB();
  db.patientInvoices.push(
    inv("a", "2026-11-05"),
    inv("b", "2026-11-05"),
    inv("c", "2026-11-06", { department: "er" }),
    inv("d", "2026-11-07", {
      credit: { accountId: "pt-p1", amount: 100 } as PatientInvoice["credit"],
    }),
    inv("e", "2026-10-31"),
  );
  return db;
}

describe("receipts register", () => {
  it("groups by day with the day total, and keeps only the chosen period", () => {
    const r = receiptsRegister(
      fixture(),
      { period: "2026-11", desk: "all", show: "all", query: "" },
      "2026-11-07",
    );
    expect(r.days.map((d) => d.date)).toEqual(["2026-11-07", "2026-11-06", "2026-11-05"]);
    expect(r.days[2]!.items.length).toBe(2);
    expect(r.days[2]!.total).toBe(200);
    expect(r.totals.total).toBe(300);
    expect(r.totals.collected).toBe(300);
    // a day page never splits a day, so each header keeps its own count and total
    expect(dayPages(r.days, 2).map((p) => p.length)).toEqual([2, 1]);
  });

  it("counts the desk cards over the whole period, before the desk and search filters", () => {
    const r = receiptsRegister(
      fixture(),
      { period: "2026-11", desk: "er", show: "all", query: "" },
      "2026-11-07",
    );
    expect(r.days.flatMap((d) => d.items).map((x) => x.inv.id)).toEqual(["c"]);
    expect(r.deskStats["lab"]).toEqual({ count: 3, total: 300, today: 100 });
    expect(r.deskStats["er"]).toEqual({ count: 1, total: 100, today: 0 });
  });

  it("excludes cancelled receipts and paid refunds from totals and desk counts", () => {
    const db = fixture();
    db.patientInvoices.find((i) => i.id === "a")!.cancelledAt = 1_000;
    db.refunds.push({
      id: "r1",
      invoiceId: "b",
      amount: 40,
      status: "paid",
    } as never);
    const r = receiptsRegister(
      db,
      { period: "2026-11", desk: "all", show: "all", query: "" },
      "2026-11-07",
    );
    expect(r.totals.total).toBe(160);
    expect(r.totals.collected).toBe(160);
    expect(r.deskStats["lab"]).toEqual({ count: 2, total: 160, today: 100 });
    expect(r.deskStats["er"]).toEqual({ count: 1, total: 100, today: 0 });
    const rows = r.days.flatMap((d) => d.items);
    expect(rows.find((x) => x.inv.id === "a")!.netTotal).toBe(0);
    expect(rows.find((x) => x.inv.id === "b")!.netTotal).toBe(60);
    expect(r.days.find((d) => d.date === "2026-11-05")!.total).toBe(60);
  });

  it("filters the unpaid remainder and searches the service lines", () => {
    const db = fixture();
    const rest = receiptsRegister(
      db,
      { period: "2026-11", desk: "all", show: "rest", query: "" },
      "2026-11-07",
    );
    expect(rest.days.flatMap((d) => d.items).map((x) => x.inv.id)).toEqual(["d"]);
    expect(rest.totals.rest).toBe(100);
    const search = receiptsRegister(
      db,
      { period: "2026-11", desk: "all", show: "all", query: "خدمة c" },
      "2026-11-07",
    );
    expect(search.days.flatMap((d) => d.items).map((x) => x.inv.id)).toEqual(["c"]);
  });

  it("shrinks the unpaid part after a collection and hides settled receipts from the rest filter", () => {
    const db = fixture();
    db.transactions.push({
      id: "col-1",
      date: "2026-11-08",
      createdAt: 2,
      kind: "in",
      amount: 60,
      source: "collection",
      ref: "pt-p1",
      department: "general",
      description: "تحصيل",
      receiptId: "COL-1",
      boxId: "main",
    } as never);
    const partial = receiptsRegister(
      db,
      { period: "2026-11", desk: "all", show: "rest", query: "" },
      "2026-11-08",
    );
    const d = partial.days[0]!.items[0]!;
    expect(d.inv.id).toBe("d");
    expect(d.rest).toBe(100);
    expect(d.remaining).toBe(40);
    expect(partial.totals.rest).toBe(40);

    db.transactions.push({
      id: "col-2",
      date: "2026-11-09",
      createdAt: 3,
      kind: "in",
      amount: 40,
      source: "collection",
      ref: "pt-p1",
      department: "general",
      description: "تحصيل",
      receiptId: "COL-2",
      boxId: "main",
    } as never);
    const settled = receiptsRegister(
      db,
      { period: "2026-11", desk: "all", show: "rest", query: "" },
      "2026-11-09",
    );
    expect(settled.days).toEqual([]);
    expect(settled.totals.rest).toBe(0);
    const all = receiptsRegister(
      db,
      { period: "2026-11", desk: "all", show: "all", query: "" },
      "2026-11-09",
    );
    const row = all.days.flatMap((day) => day.items).find((x) => x.inv.id === "d")!;
    expect(row.rest).toBe(100);
    expect(row.remaining).toBe(0);
  });
});
