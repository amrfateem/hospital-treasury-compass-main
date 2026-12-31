/**
 * Everything the dashboard shows, computed on the server from the document with the same pure
 * functions the screen used, so the figures cannot drift. The screen receives numbers and a few
 * rows instead of the whole ledger.
 */
import { readState } from "./state.server";
import { viewFor } from "./ops";
import { boxBalance } from "./finance";
import { buildJournal } from "./ledger";
import { dashboardTotals, type PeriodTotals } from "./income-expense";
import { controlAlerts } from "./control";
import { can } from "./permissions";
import { invoiceAmounts } from "./finance";
import { ICU_BOX_ID, MAIN_BOX_ID, isBank, type Transaction } from "./model";
import type { Me } from "./me";

export interface DashboardData {
  today: { receipts: number; paid: number; inpatients: number; waiting: number };
  month: { receipts: number; paid: number };
  cash: { main: number; icu: number; banks: number };
  totals: { day: PeriodTotals; month: PeriodTotals; year: PeriodTotals };
  depts: { id: string; inn: number; out: number; net: number }[];
  recent: Transaction[];
  alerts: { title: string }[];
  empty: boolean;
  hasBanks: boolean;
}

let cache: { key: string; value: DashboardData } | null = null;

export async function dashboardData(me: Me, today: string, period: string): Promise<DashboardData> {
  const { db: full, version } = await readState();
  const key = `${me.id}|${version}|${today}|${period}|${JSON.stringify(me)}`;
  if (cache?.key === key) return cache.value;
  const db = viewFor(full, me);
  const todays = db.patientInvoices.filter((i) => i.date === today);
  const monthly = db.patientInvoices.filter((i) => i.date.startsWith(period));
  const entries = buildJournal(db, today);
  const monthTx = db.transactions.filter((t) => t.date.startsWith(period));
  const depts = db.departments
    .map((d) => {
      const t = monthTx.filter((x) => x.department === d.id && x.source !== "opening");
      const inn = t.filter((x) => x.kind === "in").reduce((s, x) => s + x.amount, 0);
      const out = t.filter((x) => x.kind === "out").reduce((s, x) => s + x.amount, 0);
      return { id: d.id, inn, out, net: inn - out };
    })
    .filter((x) => x.inn + x.out > 0)
    .sort((a, b) => b.inn + b.out - (a.inn + a.out));
  const banks = db.cashboxes.filter((b) => isBank(b) && b.active);
  const value: DashboardData = {
    today: {
      receipts: todays.length,
      paid: todays.reduce((s, i) => s + invoiceAmounts(i).paidNow, 0),
      inpatients: db.admissions.filter((a) => a.status === "open").length,
      waiting: 0,
    },
    month: {
      receipts: monthly.length,
      paid: monthly.reduce((s, i) => s + invoiceAmounts(i).paidNow, 0),
    },
    cash: {
      main: boxBalance(MAIN_BOX_ID, db.transactions, db.transfers),
      icu: boxBalance(ICU_BOX_ID, db.transactions, db.transfers),
      banks: banks.reduce((s, b) => s + boxBalance(b.id, db.transactions, db.transfers), 0),
    },
    totals: dashboardTotals(entries, today),
    depts,
    recent: [...db.transactions]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .slice(0, 8),
    alerts: can(me, "approvals", "view")
      ? controlAlerts(db, `${period}-01`, `${period}-31`, today)
          .filter((a) => a.level === "high")
          .map((a) => ({ title: a.title }))
      : [],
    empty: !db.transactions.length && !db.employees.length,
    hasBanks: banks.length > 0,
  };
  cache = { key, value };
  return value;
}
