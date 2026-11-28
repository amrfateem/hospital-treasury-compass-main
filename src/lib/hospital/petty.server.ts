/**
 * Petty-cash register: every small expense paid from a treasury, its category and department, plus
 * the box balances the request list needs. Moved out of the page so the browser does not scan the
 * whole ledger.
 */
import { findDepartment } from "./constants";
import { groupTotals } from "./expenses";
import { boxBalance } from "./finance";
import { listLabel, MAIN_BOX_ID, type HospitalDB, type Transaction } from "./model";
import { matches } from "./search";

export interface PettyFilter {
  period: string; // "YYYY-MM" or "all"
  query: string;
  currentPeriod: string;
}

export interface PettyLedger {
  rows: Transaction[];
  spent: number;
  ytd: number;
  byCat: { id: string; label: string; total: number; count: number; share: number }[];
  byDept: { id: string; label: string; total: number; count: number; share: number }[];
}

export function pettyLedger(db: HospitalDB, f: PettyFilter): PettyLedger {
  const all = db.transactions.filter((t) => t.source === "petty" && t.kind === "out");
  const inPeriod = (
    f.period === "all" ? all : all.filter((t) => t.date.startsWith(f.period))
  ).filter((t) => matches(f.query, t.description, t.receiptId, t.paidTo, t.by));
  // The year-to-date figure always describes a year: "all periods" falls back to the current one.
  const year = (f.period === "all" ? f.currentPeriod : f.period).slice(0, 4);
  const rows = [...inPeriod].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
  );
  return {
    rows,
    spent: inPeriod.reduce((s, t) => s + t.amount, 0),
    ytd: all.filter((t) => t.date.startsWith(year)).reduce((s, t) => s + t.amount, 0),
    byCat: groupTotals(rows, (r) => ({
      id: r.category ?? "-",
      label: r.category ? listLabel(db.lists.pettyCategories, r.category) : "أخرى",
    })),
    byDept: groupTotals(rows, (r) => ({
      id: r.department,
      label: findDepartment(db.departments, r.department).name,
    })),
  };
}

/** Current balance of every cash box, for the request list and the main-treasury card. */
export function cashBalances(db: HospitalDB): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of db.cashboxes) out[b.id] = boxBalance(b.id, db.transactions, db.transfers);
  out[MAIN_BOX_ID] ??= boxBalance(MAIN_BOX_ID, db.transactions, db.transfers);
  return out;
}
