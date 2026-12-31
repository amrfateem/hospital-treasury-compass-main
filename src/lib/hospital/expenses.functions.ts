import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

const filters = z.object({
  period: z.string().max(10),
  dept: z.string().max(60),
  cat: z.string().max(60),
  box: z.string().max(60),
  method: z.string().max(60).optional(),
  query: z.string().max(100),
  page: z.number().int().min(0).max(100000),
  perPage: z.number().int().min(10).max(10_000).optional(),
});

/** Page changes for the same filter reuse the built register (a month is ~2k expenses). */
let cache: {
  key: string;
  ledger: Awaited<ReturnType<(typeof import("./expenses.server"))["expensesLedger"]>>;
} | null = null;
const CACHE_ROWS = 25_000;

/** One page of the expense register with its totals and per-category/per-department breakdown. */
export const getExpenses = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "expenses", "view");
    const { expensesLedger } = await import("./expenses.server");
    const { db, version } = await board(context.me);
    const key = `${context.me.id}|${version}|${data.period}|${data.dept}|${data.cat}|${data.box}|${data.method ?? "all"}|${data.query}`;
    let ledger = cache?.key === key ? cache.ledger : null;
    if (!ledger) {
      ledger = expensesLedger(db, {
        period: data.period,
        dept: data.dept,
        cat: data.cat,
        box: data.box,
        method: data.method,
        query: data.query,
      });
      cache = ledger.rows.length <= CACHE_ROWS ? { key, ledger } : null;
    }
    const perPage = data.perPage ?? 50;
    const pages = Math.max(1, Math.ceil(ledger.rows.length / perPage));
    const page = Math.min(data.page, pages - 1);
    return {
      rows: ledger.rows.slice(page * perPage, page * perPage + perPage),
      total: ledger.total,
      count: ledger.count,
      categories: ledger.categories,
      byCat: ledger.byCat,
      byDept: ledger.byDept,
      pages,
      page,
    };
  });
