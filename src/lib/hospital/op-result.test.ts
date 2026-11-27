import { describe, expect, it } from "vitest";
import { emptyDB, type PatientInvoice, type Transaction } from "./model";
import { opResultData } from "./op-result";

const invoice: PatientInvoice = {
  id: "inv-1",
  number: "INV-1",
  date: "2026-11-20",
  patientName: "مريض",
  department: "clinics",
  items: [{ description: "كشف", qty: 1, unitPrice: 100 }],
  discount: 0,
  paymentMethod: "cash",
  createdAt: 1,
};
const tx: Transaction = {
  id: "tx-1",
  date: "2026-11-20",
  kind: "in",
  amount: 100,
  department: "clinics",
  description: "تحصيل",
  receiptId: "R-1",
  source: "manual",
  createdAt: 1,
};

describe("server-first save results", () => {
  it("hands the saved receipt back so it can be printed", () => {
    const db = { ...emptyDB(), patientInvoices: [invoice] };
    expect(opResultData("savePatientInvoice", { id: "inv-1", input: {} }, db)).toEqual({ invoice });
    expect(opResultData("savePatientInvoice", { id: "missing" }, db)).toEqual({ invoice: null });
  });

  it("hands a saved movement back", () => {
    const db = { ...emptyDB(), transactions: [tx] };
    expect(opResultData("addTransaction", { id: "tx-1" }, db)).toEqual({ transaction: tx });
  });

  it("returns nothing for ops a screen does not read back", () => {
    expect(opResultData("deletePatientInvoice", { id: "inv-1" }, emptyDB())).toBeUndefined();
    expect(opResultData("savePatientInvoice", {}, emptyDB())).toBeUndefined();
  });
});
