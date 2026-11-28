/**
 * Clearing a date range: every dated record that belongs to [from, to] leaves the document, while
 * master data (departments, services, price lists, staff, stock catalog) stays.
 *
 * Pure and shared by the preview, the operation and the tests, so what the preview counts is
 * exactly what the clear removes.
 */
import type { HospitalDB, PatientInvoice } from "./model";
import { invoiceAmounts } from "./finance";

export interface ClearRange {
  /** Inclusive, "YYYY-MM-DD". */
  from: string;
  to: string;
}

export interface ClearedGroup {
  /** Collection name, or a SQL table name for the counts the server adds. */
  name: string;
  label: string;
  count: number;
  /** Money total of the removed records, when the records carry an amount. */
  amount: number;
}

export interface ClearedSummary {
  groups: ClearedGroup[];
  count: number;
  amount: number;
}

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const DAY = /^\d{4}-\d{2}-\d{2}/;
const takeDay = (v: unknown) => (typeof v === "string" && DAY.test(v) ? v.slice(0, 10) : null);

/**
 * The day a record belongs to, using the same fields the chunk layout uses for its month, so a
 * record never falls in one month for storage and another for clearing.
 */
export function dayOf(item: unknown): string | null {
  const r = (item ?? {}) as Record<string, unknown>;
  const fromDate = takeDay(r["date"]) ?? takeDay(r["from"]);
  if (fromDate) return fromDate;
  for (const key of ["openedAt", "at", "requestedAt", "createdAt", "startsAt"]) {
    const v = r[key];
    const asDay = takeDay(v);
    if (asDay) return asDay;
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return dayFormat.format(new Date(v));
  }
  return null;
}

export const inRange = (day: string | null, range: ClearRange) =>
  day !== null && day >= range.from && day <= range.to;

interface GroupSpec {
  name: keyof HospitalDB;
  label: string;
  amount?: (row: Record<string, unknown>) => number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Collections removed by date. `auditLog` stays: the trail of what was cleared is kept. */
const GROUPS: GroupSpec[] = [
  { name: "transactions", label: "حركات الخزينة", amount: (r) => num(r["amount"]) },
  {
    name: "patientInvoices",
    label: "فواتير المرضى",
    amount: (r) => invoiceAmounts(r as unknown as PatientInvoice).total,
  },
  { name: "refunds", label: "المرتجعات", amount: (r) => num(r["amount"]) },
  { name: "advances", label: "السلف", amount: (r) => num(r["amount"]) },
  { name: "creditCharges", label: "مديونيات العملاء", amount: (r) => num(r["amount"]) },
  { name: "supplierInvoices", label: "فواتير الموردين", amount: (r) => num(r["subtotal"]) },
  { name: "supplierPayments", label: "مدفوعات الموردين", amount: (r) => num(r["amount"]) },
  { name: "doctorPayouts", label: "مدفوعات الأطباء", amount: (r) => num(r["amount"]) },
  { name: "transfers", label: "التحويلات", amount: (r) => num(r["amount"]) },
  { name: "paymentOrders", label: "أوامر الدفع", amount: (r) => num(r["amount"]) },
  { name: "pettyRequests", label: "طلبات النثريات", amount: (r) => num(r["amount"]) },
  { name: "purchaseOrders", label: "أوامر الشراء", amount: (r) => num(r["total"]) },
  { name: "issueOrders", label: "طلبات الصرف من المخزن" },
  { name: "stockMoves", label: "حركات المخزن" },
  { name: "shifts", label: "الورديات" },
  { name: "dailyClosings", label: "الإقفالات اليومية" },
  { name: "admissions", label: "حالات الإقامة" },
  { name: "bankStatements", label: "كشوف البنك" },
  { name: "journalEntries", label: "قيود اليومية اليدوية" },
  { name: "eInvoices", label: "الفواتير الإلكترونية", amount: (r) => num(r["total"]) },
  { name: "invoiceExports", label: "تصديرات الفواتير" },
  { name: "invoiceDrafts", label: "مسودات الفواتير" },
  { name: "editRequests", label: "طلبات تعديل الفواتير" },
  { name: "patientDeleteRequests", label: "طلبات حذف ملفات المرضى" },
  { name: "deviceLogs", label: "سجلات الأجهزة" },
  { name: "fileHandovers", label: "تسليم الملفات" },
];

const removeInRange = <T>(rows: T[], range: ClearRange) =>
  rows.filter((r) => !inRange(dayOf(r), range));

/** Salary postings are whole months, so a posting goes only when its month lies inside the range. */
const postingInRange = (period: string, range: ClearRange) => {
  const [y, m] = period.split("-").map(Number);
  if (!y || !m) return false;
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return `${period}-01` >= range.from && last <= range.to;
};

export interface ClearResult {
  db: HospitalDB;
  summary: ClearedSummary;
  /** The removed rows themselves, per group, for the file kept in Backups. */
  removed: Record<string, unknown[]>;
}

/**
 * Removes every dated record inside the range. The summary and the removed rows describe exactly
 * what left, so the person sees the same list before and after.
 */
export function clearPeriod(db: HospitalDB, range: ClearRange): ClearResult {
  const next: HospitalDB = { ...db };
  const groups: ClearedGroup[] = [];
  const removed: Record<string, unknown[]> = {};
  const goneTransactions = new Set<string>();

  for (const spec of GROUPS) {
    const rows = (db[spec.name] ?? []) as unknown as Record<string, unknown>[];
    const kept = removeInRange(rows, range);
    if (kept.length === rows.length) continue;
    const dropped = rows.filter((r) => inRange(dayOf(r), range));
    Object.assign(next, { [spec.name]: kept });
    removed[spec.name] = dropped;
    if (spec.name === "transactions")
      for (const r of dropped) goneTransactions.add(String(r["id"]));
    groups.push({
      name: spec.name,
      label: spec.label,
      count: dropped.length,
      amount: spec.amount
        ? Math.round(dropped.reduce((s, r) => s + spec.amount!(r), 0) * 100) / 100
        : 0,
    });
  }

  // Payroll markers and review flags belong to the records above; leaving them would keep a month
  // marked as posted or a deleted receipt waiting for review.
  const postings = db.payrollPostings ?? [];
  const keptPostings = postings.filter((p) => !postingInRange(p, range));
  if (keptPostings.length !== postings.length) {
    next.payrollPostings = keptPostings;
    groups.push({
      name: "payrollPostings",
      label: "ترحيلات الرواتب",
      count: postings.length - keptPostings.length,
      amount: 0,
    });
  }

  const reviews = db.reviews ?? {};
  const liveIds = new Set((next.transactions ?? []).map((t) => t.id));
  const keptReviews = Object.fromEntries(Object.entries(reviews).filter(([id]) => liveIds.has(id)));
  if (Object.keys(keptReviews).length !== Object.keys(reviews).length) {
    next.reviews = keptReviews;
    groups.push({
      name: "reviews",
      label: "مراجعات محذوفة",
      count: Object.keys(reviews).length - Object.keys(keptReviews).length,
      amount: 0,
    });
  }

  const count = groups.reduce((s, g) => s + g.count, 0);
  const amount = Math.round(groups.reduce((s, g) => s + g.amount, 0) * 100) / 100;
  return { db: next, summary: { groups, count, amount }, removed };
}

/** What the range would remove, without changing anything (the confirmation screen). */
export function previewClear(db: HospitalDB, range: ClearRange): ClearedSummary {
  return clearPeriod(db, range).summary;
}

/** Labels for the SQL tables the server clears in the same range (kept here for one wording). */
export const SQL_LABELS: Record<string, string> = {
  patients: "ملفات مرضى جديدة",
  medical_visits: "زيارات طبية",
  lab_orders: "تحاليل",
  appointments: "مواعيد",
  stored_files: "ملفات مرفوعة",
};
