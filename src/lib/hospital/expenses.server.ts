/**
 * The expense register: every money-out entry that is not a refund, advance, deposit or opening,
 * with its category, grouped by category and department. Moved out of the page so the browser
 * does not scan the whole ledger.
 */
import { findDepartment } from "./constants";
import { expenseCategory, expenseEntries, groupTotals } from "./expenses";
import { matches } from "./search";
import { MAIN_BOX_ID, type HospitalDB, type Transaction } from "./model";

export interface ExpenseFilter {
  period: string; // "YYYY-MM" or "all"
  dept: string;
  cat: string;
  box: string;
  method?: string | undefined;
  query: string;
}

export interface ExpenseRow extends Transaction {
  cat: { id: string; label: string };
}

export interface ExpensesLedger {
  rows: ExpenseRow[];
  total: number;
  count: number;
  /** Categories present in the period, so the filter offers only what exists. */
  categories: { id: string; label: string; total: number; count: number; share: number }[];
  byCat: { id: string; label: string; total: number; count: number; share: number }[];
  byDept: { id: string; label: string; total: number; count: number; share: number }[];
}

export function expensesLedger(db: HospitalDB, f: ExpenseFilter): ExpensesLedger {
  const all: ExpenseRow[] = expenseEntries(db.transactions).map((t) => ({
    ...t,
    cat: expenseCategory(t, db.lists),
  }));
  const inPeriod = all.filter((t) => f.period === "all" || t.date.startsWith(f.period));
  const rows = inPeriod
    .filter(
      (t) =>
        (f.dept === "all" || t.department === f.dept) &&
        (f.cat === "all" || t.cat.id === f.cat) &&
        (f.box === "all" || (t.boxId ?? MAIN_BOX_ID) === f.box) &&
        (!f.method || f.method === "all" || (t.method ?? "cash") === f.method) &&
        matches(f.query, t.description, t.receiptId, t.paidTo, t.cat.label),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  return {
    rows,
    total: rows.reduce((s, t) => s + t.amount, 0),
    count: rows.length,
    categories: groupTotals(inPeriod, (t) => t.cat),
    byCat: groupTotals(rows, (t) => t.cat),
    byDept: groupTotals(rows, (t) => ({
      id: t.department,
      label: findDepartment(db.departments, t.department).name,
    })),
  };
}
