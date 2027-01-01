/**
 * Receipt-side computations that need the whole ledger (insurer invoices, credit balances,
 * admission bills). The server runs them where the document lives and sends back only the rows.
 * Pure functions over a HospitalDB so a test can compare them with the screen's own numbers.
 */
import {
  accountsSummary,
  collectionsOf,
  creditStatement,
  dueSchedule,
  invoiceRemainingMap,
  makeInstallments,
} from "./credit";
import { admissionBill, depositsOf } from "./inpatient";
import { invoiceAmounts } from "./finance";
import { invoiceContext } from "./invoice-export";
import { deskOf } from "./catalog";
import { patientMoney } from "./patient-money";
import { matches } from "./search";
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
  const rows = accountsSummary(db, db.creditAccounts, today).sort(
    (a, b) => b.overdue - a.overdue || b.balance - a.balance,
  );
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
  const deposits = new Map<string, number>();
  for (const t of db.transactions) {
    if (t.source !== "deposit" || !t.ref) continue;
    deposits.set(t.ref, (deposits.get(t.ref) ?? 0) + (t.kind === "in" ? t.amount : -t.amount));
  }
  return db.admissions.map((admission) => ({
    admission,
    bill: admissionBill(admission, today),
    deposits: Math.round((deposits.get(admission.id) ?? 0) * 100) / 100,
    invoice: admission.invoiceId ? (invoices.get(admission.invoiceId) ?? null) : null,
  }));
}

/** One admission's account: its deposits, invoice and current bill. */
export function admissionDetail(db: HospitalDB, id: string, today: string): AdmissionRow | null {
  const admission = db.admissions.find((a) => a.id === id);
  if (!admission) return null;
  const invoice = admission.invoiceId
    ? (db.patientInvoices.find((i) => i.id === admission.invoiceId) ?? null)
    : null;
  return {
    admission,
    bill: admissionBill(admission, recentDate(admission, today)),
    deposits: depositsOf(db.transactions, admission.id),
    invoice,
  };
}

export interface ReceiptsFilter {
  period: string; // "YYYY-MM" or "all"
  desk: string; // receipt desk key or "all"
  show: "all" | "today" | "rest";
  query: string;
}

export interface ReceiptRow {
  inv: PatientInvoice;
  a: ReturnType<typeof invoiceAmounts>;
  c: ReturnType<typeof invoiceContext>;
  /** Receipt value net of paid refunds; zero for a cancelled receipt. */
  netTotal: number;
  /** Cash kept in the treasury after collections and refunds; zero for a cancelled receipt. */
  netPaid: number;
  /** Cash-basis revenue recognised (paid at desk + collected remainder + insurer share − refunds). */
  netRevenue: number;
  /** Some of the remainder was collected later, so the receipt cannot be cancelled. */
  hasCollections: boolean;
  /** Unpaid remainder kept on the patient's own account when the receipt was written. */
  rest: number;
  /** What is still unpaid on the receipt after later collections. */
  remaining: number;
}

export interface ReceiptsRegister {
  days: { date: string; items: ReceiptRow[]; total: number }[];
  totals: { total: number; collected: number; discounts: number; rest: number; insurer: number };
  deskStats: Record<string, { count: number; total: number; today: number }>;
  owedNow: ReturnType<typeof patientMoney>;
}

/**
 * The receipts register: every receipt of the period/desk/search, grouped by day, with the desk
 * cards and what each patient still owes. Built here so the browser never holds the receipts.
 */
export function receiptsRegister(
  db: HospitalDB,
  f: ReceiptsFilter,
  today: string,
  scopedInvoices?: PatientInvoice[],
): ReceiptsRegister {
  const inPeriod =
    scopedInvoices ??
    db.patientInvoices.filter((i) => f.period === "all" || i.date.startsWith(f.period));
  const refundByInvoice = new Map<string, number>();
  for (const r of db.refunds) {
    if (r.status !== "paid") continue;
    refundByInvoice.set(r.invoiceId, (refundByInvoice.get(r.invoiceId) ?? 0) + r.amount);
  }
  const remainingByInvoice = invoiceRemainingMap(db);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const netAmounts = (i: PatientInvoice) => {
    const a = invoiceAmounts(i);
    const refunded = round2(refundByInvoice.get(i.id) ?? 0);
    const left = a.credit > 0 ? Math.min(a.credit, remainingByInvoice.get(i.id) ?? a.credit) : 0;
    const collected = round2(Math.max(0, a.credit - left));
    return i.cancelledAt
      ? { a, collected, netTotal: 0, netPaid: 0, netRevenue: 0 }
      : {
          a,
          collected,
          netTotal: round2(Math.max(0, a.total - refunded)),
          netPaid: round2(Math.max(0, a.paidNow + collected - refunded)),
          netRevenue: round2(
            Math.max(0, a.paidNow + a.insurerShare + collected - refunded),
          ),
        };
  };
  const deskStats: ReceiptsRegister["deskStats"] = {};
  for (const i of inPeriod) {
    if (i.cancelledAt) continue;
    const k = deskOf(i.department).key;
    const s = (deskStats[k] ??= { count: 0, total: 0, today: 0 });
    const { netTotal } = netAmounts(i);
    s.count += 1;
    s.total += netTotal;
    if (i.date === today) s.today += netTotal;
  }
  const rows = inPeriod
    .filter(
      (i) =>
        (f.desk === "all" || deskOf(i.department).key === f.desk) &&
        (f.show !== "today" || i.date === today) &&
        matches(
          f.query,
          i.patientName,
          i.number,
          i.patientPhone,
          i.patientMrn,
          ...i.items.map((x) => x.description),
        ),
    )
    .map((i) => {
      const { a, collected, netTotal, netPaid, netRevenue } = netAmounts(i);
      // Unpaid part kept on the patient's own account (not a company / installment account).
      const rest = i.credit?.accountId.startsWith("pt-") ? a.credit : 0;
      return {
        inv: i,
        a,
        c: invoiceContext(db, i),
        netTotal,
        netPaid,
        netRevenue,
        hasCollections: collected > 0.001,
        rest,
        remaining: 0,
      };
    })
    .filter((r) => f.show !== "rest" || r.rest > 0)
    .sort((a, b) => b.inv.date.localeCompare(a.inv.date) || b.inv.createdAt - a.inv.createdAt);
  // Collections settle the oldest debt first, so a receipt's unpaid part shrinks over time.
  for (const r of rows)
    r.remaining =
      r.rest > 0
        ? Math.round(Math.min(r.rest, remainingByInvoice.get(r.inv.id) ?? r.rest) * 100) / 100
        : 0;
  const visibleRows = rows.filter((r) => f.show !== "rest" || r.remaining > 0.001);
  // What each patient still owes now (after later collections), to mark settled receipts.
  const ids = [
    ...new Set(
      visibleRows.filter((r) => r.rest > 0 && r.inv.patientId).map((r) => r.inv.patientId!),
    ),
  ];
  const owedNow = ids.length ? patientMoney(db, ids) : {};
  const days: ReceiptsRegister["days"] = [];
  for (const r of visibleRows) {
    const last = days[days.length - 1];
    if (last && last.date === r.inv.date) {
      last.items.push(r);
      last.total += r.netRevenue;
    } else days.push({ date: r.inv.date, items: [r], total: r.netRevenue });
  }
  return {
    days,
    totals: {
      total: visibleRows.reduce((s, r) => s + r.netRevenue, 0),
      collected: visibleRows.reduce((s, r) => s + r.netPaid, 0),
      discounts: visibleRows.reduce((s, r) => s + r.a.discount, 0),
      rest: visibleRows.reduce((s, r) => s + r.remaining, 0),
      insurer: visibleRows.reduce((s, r) => s + r.a.insurerShare, 0),
    },
    deskStats,
    owedNow,
  };
}

/** Open admissions settle as of today; a discharged one as of its discharge date. */
function recentDate(admission: Admission, today: string) {
  return admission.status === "open" ? today : (admission.dischargeDate ?? today);
}
