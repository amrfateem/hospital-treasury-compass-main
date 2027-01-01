import { describe, expect, it } from "vitest";
import { doctorActivity, doctorWorkDetails } from "./finance";
import { buildJournal } from "./ledger";
import { emptyDB, type Actor, type Doctor, type HospitalDB, type ServiceItem } from "./model";
import { runOp, type OpCtx } from "./ops";

const owner: Actor = { id: "u-admin", name: "المدير", role: "admin" };
const ctx = (now = 1_000, today = "2026-11-14"): OpCtx => ({ now, today, actor: owner });

const drA: Doctor = {
  id: "dA",
  name: "أحمد",
  specialty: "باطنة",
  department: "clinics",
  active: true,
  monthlySalary: 0,
  consultPercent: 40,
  surgeryFee: 0,
  supervisionPerDay: 0,
};
const drB: Doctor = {
  id: "dB",
  name: "سارة",
  specialty: "قلب",
  department: "clinics",
  active: true,
  monthlySalary: 0,
  consultPercent: 0,
  surgeryFee: 0,
  supervisionPerDay: 0,
};
const consult: ServiceItem = {
  id: "s-consult",
  name: "كشف باطنة",
  price: 300,
  department: "clinics",
  kind: "consult",
};
const echo: ServiceItem = {
  id: "s-echo",
  name: "إيكو على القلب",
  price: 600,
  department: "clinics",
  kind: "procedure",
  doctorShare: { mode: "fixed", value: 50 },
};

function setup(): HospitalDB {
  let db = emptyDB();
  db = runOp(db, "saveDoctor", drA, ctx(1));
  db = runOp(db, "saveDoctor", drB, ctx(2));
  for (const [i, s] of [consult, echo].entries())
    db = runOp(db, "saveListItem", { key: "services", item: s }, ctx(3 + i));
  return db;
}

const receipt = (
  id: string,
  date: string,
  items: { description: string; qty: number; unitPrice: number; doctorId?: string }[],
  doctorId?: string,
) => ({
  id,
  input: {
    date,
    patientName: "مريض",
    department: "clinics",
    items,
    discount: 0,
    paymentMethod: "cash",
    ...(doctorId ? { doctorId } : {}),
  },
});

describe("doctor work tracking without percentage rules", () => {
  it("counts examinations, revisits, echo and services for the receipt's doctor and line doctors", () => {
    let db = setup();
    const revisit: ServiceItem = {
      id: "s-revisit",
      name: "استشارة (إعادة خلال أسبوعين)",
      price: 150,
      department: "clinics",
      kind: "consult",
    };
    db = runOp(db, "saveListItem", { key: "services", item: revisit }, ctx(4));
    db = runOp(
      db,
      "savePatientInvoice",
      receipt(
        "i1",
        "2026-11-14",
        [
          { description: "كشف باطنة", qty: 1, unitPrice: 300 },
          { description: revisit.name, qty: 1, unitPrice: 150 },
          { description: "إيكو على القلب", qty: 1, unitPrice: 600, doctorId: "dB" },
        ],
        "dA",
      ),
      ctx(10),
    );
    const a = doctorActivity(
      drA,
      db.patientInvoices,
      "2026-11-01",
      "2026-11-30",
      db.lists.services,
    );
    expect(a).toMatchObject({ invoices: 1, exams: 1, revisits: 1, extras: 0 });
    const b = doctorActivity(
      drB,
      db.patientInvoices,
      "2026-11-01",
      "2026-11-30",
      db.lists.services,
    );
    expect(b).toMatchObject({ invoices: 1, exams: 0, revisits: 0, extras: 1 });
    const details = doctorWorkDetails(
      drB,
      db.patientInvoices,
      "2026-11-01",
      "2026-11-30",
      db.lists.services,
    );
    expect(details).toHaveLength(1);
    expect(details[0]).toMatchObject({
      description: "إيكو على القلب",
      kind: "service",
      qty: 1,
      amount: 600,
    });
  });

  it("accepts a service that used to carry a doctor share without choosing a doctor", () => {
    const db = setup();
    expect(() =>
      runOp(
        db,
        "savePatientInvoice",
        receipt("i1", "2026-11-14", [{ description: "إيكو على القلب", qty: 1, unitPrice: 600 }]),
        ctx(10),
      ),
    ).not.toThrow();
  });

  it("does not accrue automatic doctor dues in the ledger", () => {
    let db = setup();
    db = runOp(
      db,
      "savePatientInvoice",
      receipt("i1", "2026-11-14", [{ description: "إيكو على القلب", qty: 1, unitPrice: 600 }], "dA"),
      ctx(10),
    );
    const owed = buildJournal(db, "2026-12-31")
      .flatMap((e) => e.lines)
      .filter((l) => l.account === "2450-dA" || l.account === "5300")
      .reduce((s, l) => s + l.credit - l.debit, 0);
    expect(owed).toBe(0);
  });
});
