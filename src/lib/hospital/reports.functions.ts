import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireAnyLevel, requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

const filters = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  department: z.string().max(60).optional(),
  source: z.string().max(60).optional(),
  box: z.string().max(60).optional(),
});

/** Payment report for a period and its filters, built where the ledger lives. */
export const getPaymentsReport = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "reports", "view");
    const [{ paymentsReport }, { TX_SOURCE_LABELS }] = await Promise.all([
      import("@/lib/hospital/reports"),
      import("@/lib/hospital/model"),
    ]);
    const { db } = await board(context.me);
    const sources = [
      ...new Set(
        db.transactions
          .filter((x) => x.kind === "out" && x.source !== "shift")
          .map((x) => x.source),
      ),
    ];
    return {
      report: paymentsReport(db, {
        from: data.from,
        to: data.to,
        department: data.department ?? "all",
        source: data.source ?? "all",
        box: data.box ?? "all",
      }),
      sources: sources.map((s) => ({ id: s, label: TX_SOURCE_LABELS[s] ?? s })),
    };
  });

/** Statement building for a branch and period: the pages no longer hold the 40 MB journal. */
export const getFinancialStatements = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        from: z.string().max(10),
        to: z.string().max(10),
        branch: z.string().max(60),
        center: z.string().max(60).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "accounting", "view");
    const [
      { buildJournal, incomeStatement, balanceSheet, trialBalance, dailyCashFlow },
      { dbForBranch },
    ] = await Promise.all([import("./ledger"), import("./branches")]);
    const { db } = await board(context.me);
    const entries = buildJournal(dbForBranch(db, data.branch), data.to);
    // The balance sheet is always consolidated: cash moves between branches as transfers.
    const all = data.branch === "all" ? entries : buildJournal(db, data.to);
    return {
      income: incomeStatement(entries, data.from, data.to, data.center),
      balance: balanceSheet(all, data.to),
      trial: trialBalance(entries, data.from, data.to),
      cash: dailyCashFlow(entries, data.from, data.to),
    };
  });

/** Cost-center profitability (with the optional shared-cost allocation) for one period. */
export const getCostCenters = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z.object({ prefix: z.string().max(10), branch: z.string().max(60) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "costCenters", "view");
    const [{ costCenters, allocateSharedCosts }, { dbForBranch }] = await Promise.all([
      import("./finance"),
      import("./branches"),
    ]);
    const { db } = await board(context.me);
    const b = dbForBranch(db, data.branch);
    const report = costCenters(
      {
        invoices: b.patientInvoices,
        supplierInvoices: b.supplierInvoices,
        transactions: b.transactions,
        assets: b.assets,
      },
      data.prefix,
      db.departments.map((d) => d.id),
    );
    const shared = new Set(
      db.departments
        .filter((d) => d.group === "admin" || d.group === "services" || d.id === "general")
        .map((d) => d.id),
    );
    return { ...report, alloc: allocateSharedCosts(report.rows, shared) };
  });

/** The revenue and expense lines of one cost centre (its drill-down sheet). */
export const getCostCenterLines = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ dept: z.string().max(60), from: z.string().max(10), to: z.string().max(10) })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "costCenters", "view");
    const [{ buildJournal, costCenterLines }, { dbForBranch }] = await Promise.all([
      import("./ledger"),
      import("./branches"),
    ]);
    const { db } = await board(context.me);
    return costCenterLines(
      buildJournal(dbForBranch(db, "all"), data.to),
      data.dept,
      data.from,
      data.to,
    );
  });

/** The year's profit split by month and cost centre (same numbers as the income statement). */
export const getYearProfit = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ year: z.number().int().min(2000).max(2100) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "reports", "view");
    const [{ buildJournal, typeOf }, { yearProfit }, { dbForBranch }] = await Promise.all([
      import("./ledger"),
      import("./profits"),
      import("./branches"),
    ]);
    const { db } = await board(context.me);
    const entries = buildJournal(dbForBranch(db, "all"), `${data.year}-12-31`);
    return yearProfit(entries, data.year, typeOf);
  });

/** Revenue report for a period (its detail lines included), with the ledger cross-check. */
export const getRevenueReport = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        from: z.string().max(10),
        to: z.string().max(10),
        department: z.string().max(60),
        method: z.string().max(60),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "reports", "view");
    const [
      { revenueReport },
      { revenueExpenseReport },
      { buildJournal, chartOfAccounts },
      { dbForBranch },
    ] = await Promise.all([
      import("./reports"),
      import("./income-expense"),
      import("./ledger"),
      import("./branches"),
    ]);
    const { db } = await board(context.me);
    const branch = dbForBranch(db, "all");
    const entries = buildJournal(branch, data.to);
    const accounts = chartOfAccounts(db);
    return {
      report: revenueReport(db, {
        from: data.from,
        to: data.to,
        department: data.department,
        method: data.method,
      }),
      ledgerRevenue: revenueExpenseReport(entries, accounts, data.from, data.to, (id) => id).revenue
        .total,
    };
  });

/** Income, expenses and petty spending by account and centre, plus its two cross-checks. */
export const getRevenueExpenses = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z.object({ from: z.string().max(10), to: z.string().max(10) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAnyLevel(context, ["accounting", "expenses"], "view");
    const [
      { revenueExpenseReport },
      { buildJournal, chartOfAccounts, incomeStatement, dailyCashFlow },
      { dbForBranch },
      { findDepartment },
    ] = await Promise.all([
      import("./income-expense"),
      import("./ledger"),
      import("./branches"),
      import("./constants"),
    ]);
    const { db } = await board(context.me);
    const entries = buildJournal(dbForBranch(db, "all"), data.to);
    return {
      report: revenueExpenseReport(
        entries,
        chartOfAccounts(db),
        data.from,
        data.to,
        (id) => findDepartment(db.departments, id).name,
      ),
      income: incomeStatement(entries, data.from, data.to),
      cash: dailyCashFlow(entries, data.from, data.to),
    };
  });

/** Actual results behind a fiscal budget: this year, last year, and the income statement. */
export const getFiscalBudgetActuals = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ year: z.number().int().min(2000).max(2100) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "costCenters", "view");
    const [{ buildJournal, typeOf, incomeStatement }, { yearProfit }, { dbForBranch }] =
      await Promise.all([import("./ledger"), import("./profits"), import("./branches")]);
    const { db } = await board(context.me);
    const entries = buildJournal(dbForBranch(db, "all"), `${data.year}-12-31`);
    return {
      actual: yearProfit(entries, data.year, typeOf),
      prevActual: yearProfit(entries, data.year - 1, typeOf),
      statement: incomeStatement(entries, `${data.year}-01-01`, `${data.year}-12-31`),
    };
  });

/** Plan versus actual per department for the months chosen on the budget page. */
export const getBudgetActuals = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        year: z.number().int().min(2000).max(2100),
        months: z.array(z.number().int().min(1).max(12)).max(12),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "costCenters", "view");
    const [{ costCenters }, { dbForBranch }] = await Promise.all([
      import("./finance"),
      import("./branches"),
    ]);
    const { db } = await board(context.me);
    const b = dbForBranch(db, "all");
    const map = new Map<string, { dept: string; revenue: number; expense: number }>();
    for (const m of data.months) {
      const r = costCenters(
        {
          invoices: b.patientInvoices,
          supplierInvoices: b.supplierInvoices,
          transactions: b.transactions,
          assets: b.assets,
        },
        `${data.year}-${String(m).padStart(2, "0")}`,
      );
      for (const x of r.rows) {
        const cur = map.get(x.dept) ?? { dept: x.dept, revenue: 0, expense: 0 };
        cur.revenue += x.revenue;
        cur.expense += x.expenses;
        map.set(x.dept, cur);
      }
    }
    return [...map.values()];
  });

/** Monthly and annual closing for the chosen period, computed from the server's ledger. */ export const getClosing =
  createServerFn({ method: "POST" })
    .middleware([requireAuth])
    .inputValidator((d: unknown) =>
      z.object({ period: z.string().max(10), year: z.number().int().min(2000).max(2100) }).parse(d),
    )
    .handler(async ({ data, context }) => {
      await requireLevel(context, "closing", "view");
      const [{ monthlyClosing, annualClosing }, { sortDepartments }] = await Promise.all([
        import("./finance"),
        import("./constants"),
      ]);
      const { db } = await board(context.me);
      const order = sortDepartments(db.departments).map((d) => d.id);
      return {
        monthly: monthlyClosing(db.transactions, data.period, order),
        annual: annualClosing(db.transactions, data.year, order),
      };
    });
