/**
 * Receipt-side computations that need the whole ledger (insurer invoices, credit balances,
 * admission bills). The server runs them where the document lives and sends back only the rows.
 * Pure functions over a HospitalDB so a test can compare them with the screen's own numbers.
 */
import { accountSummary, collectionsOf, creditStatement, dueSchedule } from "./credit";
import { admissionBill, depositsOf } from "./inpatient";
import { invoiceAmounts } from "./finance";
import type { AccountSummary } from "./credit";
import type { Admission, CreditAccount, HospitalDB, PatientInvoice } from "./model";

export interface InsuredRow {
  inv: PatientInvoice;
  a: ReturnType<typeof invoiceAmounts>;
}

/** Invoices whose insurer owes a share, oldest first. */
export function insuredInvoices(db: HospitalDB): InsuredRow[] {
  return db.patientInvoices
    .filter((i) => i.payer)
    .map((inv) => ({ inv, a: invoiceAmounts(inv) }))
    .filter((r) => r.a.insurerShare > 0)
    .sort((x, y) => x.inv.date.localeCompare(y.inv.date));
}

export interface ReceivableBoard {
  rows: AccountSummary[];
  collectedThisMonth: number;
}

/** Every credit account with its balance, plus this month's collections. */
export function receivablesBoard(db: HospitalDB, today: string): ReceivableBoard {
  const month = today.slice(0, 7);
  const rows = db.creditAccounts
    .map((account) => accountSummary(db, account, today))
    .sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);
  const collectedThisMonth = db.transactions
    .filter((t) => t.source === "collection" && t.date.startsWith(month))
    .reduce((s, t) => s + t.amount, 0);
  return { rows, collectedThisMonth };
}

export interface CreditDetail {
  account: CreditAccount;
  statement: ReturnType<typeof creditStatement>;
  schedule: ReturnType<typeof dueSchedule>;
  collections: ReturnType<typeof collectionsOf>;
}

/** Statement, instalment schedule and collections of one account. */
export function creditAccountDetail(
  db: HospitalDB,
  accountId: string,
  today: string,
): CreditDetail | null {
  const account = db.creditAccounts.find((a) => a.id === accountId);
  if (!account) return null;
  return {
    account,
    statement: creditStatement(db, account),
    schedule: dueSchedule(db, account, today),
    collections: collectionsOf(db, account.id),
  };
}

export interface AdmissionRow {
  admission: Admission;
  bill: ReturnType<typeof admissionBill>;
  deposits: number;
  invoice: PatientInvoice | null;
}

/** Admissions with their live bill, deposits and final invoice. */
export function admissionRows(db: HospitalDB, today: string): AdmissionRow[] {
  const invoices = new Map(db.patientInvoices.map((i) => [i.id, i]));
  return db.admissions.map((admission) => ({
    admission,
    bill: admissionBill(admission, today),
    deposits: depositsOf(db.transactions, admission.id),
    invoice: admission.invoiceId ? (invoices.get(admission.invoiceId) ?? null) : null,
  }));
}

/** One admission's account: its deposits, invoice and current bill. */
export function admissionDetail(db: HospitalDB, id: string, today: string): AdmissionRow | null {
  const admission = db.admissions.find((a) => a.id === id);
  if (!admission) return null;
  const invoice = admission.invoiceId ? (db.patientInvoices.find((i) => i.id === admission.invoiceId) ?? null) : null;
  return {
    admission,
    bill: admissionBill(admission, recentDate(admission, today)),
    deposits: depositsOf(db.transactions, admission.id),
    invoice,
  };
}

/** Open admissions settle as of today; a discharged one as of its discharge date. */
function recentDate(admission: Admission, today: string) {
  return admission.status === "open" ? today : (admission.dischargeDate ?? today);
}
