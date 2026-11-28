// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  emptyDB,
  type Admission,
  type CreditAccount,
  type PatientInvoice,
  type Transaction,
} from "./model";
import {
  admissionDetail,
  admissionRows,
  creditAccountDetail,
  insuredInvoices,
  receivablesBoard,
} from "./receipts.server";
import { accountSummary } from "./credit";
import { admissionBill, depositsOf } from "./inpatient";
import { invoiceAmounts } from "./finance";

const today = "2026-11-27";

const invoice = (n: number, patch: Partial<PatientInvoice> = {}): PatientInvoice => ({
  id: `inv-${n}`,
  number: `INV-${n}`,
  date: n === 1 ? "2026-11-20" : "2026-11-21",
  patientName: `مريض ${n}`,
  department: "clinics",
  items: [{ description: "كشف", qty: 1, unitPrice: 1000 }],
  discount: 0,
  paymentMethod: "cash",
  createdAt: n,
  ...patch,
});

const tx = (id: string, amount: number, patch: Partial<Transaction> = {}): Transaction => ({
  id,
  date: "2026-11-25",
  kind: "in",
  amount,
  department: "clinics",
  description: "تحصيل",
  receiptId: id,
  source: "collection",
  createdAt: 1,
  ...patch,
});

function fixture() {
  const db = emptyDB();
  const account: CreditAccount = {
    id: "acc-1",
    kind: "company",
    name: "شركة",
    active: true,
    createdAt: 1,
    termsDays: 30,
  };
  db.creditAccounts.push(account);
  db.patientInvoices.push(
    invoice(1, {
      payer: { payerId: "p1", percent: 50 },
      insurerPaid: { date: "2026-11-26", boxId: "main", method: "bank" },
    }),
    invoice(2, { payer: { payerId: "p1", percent: 25 } }),
    invoice(3),
  );
  db.creditCharges.push({
    id: "ch-1",
    accountId: account.id,
    number: "CHG-1",
    date: "2026-11-10",
    kind: "opening",
    description: "رصيد افتتاحي",
    amount: 800,
    department: "clinics",
    createdAt: 1,
  });
  db.transactions.push(tx("col-1", 300, { ref: account.id, description: "تحصيل من الشركة" }));
  db.admissions.push({
    id: "adm-1",
    number: "ADM-1",
    patientName: "مريض مقيم",
    patientId: "pt-1",
    status: "open",
    date: "2026-11-24",
    ward: "general",
    roomRate: 500,
    supervisionRate: 100,
    charges: [{ id: "c1", date: "2026-11-25", description: "خدمة", qty: 1, unitPrice: 200 }],
    createdAt: 1,
  } as Admission);
  db.transactions.push(
    tx("dep-1", 1000, { source: "deposit", ref: "adm-1", description: "تأمين دخول" }),
  );
  return db;
}

describe("receipt screens read the same numbers the screen used", () => {
  it("lists insurer invoices exactly as the old page did", () => {
    const db = fixture();
    const rows = insuredInvoices(db);
    expect(rows.map((r) => r.inv.id)).toEqual(["inv-1", "inv-2"]);
    expect(rows.map((r) => r.a.insurerShare)).toEqual([500, 250]);
  });

  it("builds the receivables board with the same balances and month collections", () => {
    const db = fixture();
    const board = receivablesBoard(db, today);
    const old = db.creditAccounts.map((a) => accountSummary(db, a, today));
    expect(board.rows).toEqual(old);
    expect(board.rows[0]!.balance).toBe(500);
    expect(board.collectedThisMonth).toBe(300);
  });

  it("gives the statement sheet the same statement, schedule and collections", () => {
    const db = fixture();
    const detail = creditAccountDetail(db, "acc-1", today)!;
    expect(detail.statement.rows.length).toBeGreaterThan(0);
    expect(detail.collections.map((c) => c.id)).toEqual(["col-1"]);
    expect(detail.schedule.length).toBeGreaterThan(0);
  });

  it("keeps admission bills, deposits and the final invoice identical", () => {
    const db = fixture();
    const adm = db.admissions[0]!;
    const rows = admissionRows(db, today);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.bill).toEqual(admissionBill(adm, today));
    expect(rows[0]!.deposits).toBe(depositsOf(db.transactions, adm.id));
    expect(rows[0]!.deposits).toBe(1000);
    expect(rows[0]!.invoice).toBeNull();
    const one = admissionDetail(db, adm.id, today)!;
    expect(one.bill).toEqual(rows[0]!.bill);
  });
});
