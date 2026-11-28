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
    expect(r.totals.total).toBe(400);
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
});
