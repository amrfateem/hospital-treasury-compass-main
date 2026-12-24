import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

const filters = z.object({
  period: z.string().max(10),
  query: z.string().max(100),
  page: z.number().int().min(0).max(100000),
  perPage: z.number().int().min(10).max(10_000).optional(),
});

let cache: {
  key: string;
  ledger: Awaited<ReturnType<(typeof import("./petty.server"))["pettyLedger"]>>;
} | null = null;
const CACHE_ROWS = 25_000;

/** One page of the petty-cash register, its totals, the box balances and the year-to-date spend. */
export const getPetty = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "pettyCash", "view");
    const [{ pettyLedger, cashBalances }, { periodOf }] = await Promise.all([
      import("./petty.server"),
      import("./format"),
    ]);
    const { db, version } = await board(context.me);
    const key = `${context.me.id}|${version}|${data.period}|${data.query}`;
    let ledger = cache?.key === key ? cache.ledger : null;
    if (!ledger) {
      ledger = pettyLedger(db, {
        period: data.period,
        query: data.query,
        currentPeriod: periodOf(new Date()),
      });
      cache = ledger.rows.length <= CACHE_ROWS ? { key, ledger } : null;
    }
    const perPage = data.perPage ?? 50;
    const pages = Math.max(1, Math.ceil(ledger.rows.length / perPage));
    const page = Math.min(data.page, pages - 1);
    return {
      rows: ledger.rows.slice(page * perPage, page * perPage + perPage),
      spent: ledger.spent,
      ytd: ledger.ytd,
      byCat: ledger.byCat,
      byDept: ledger.byDept,
      count: ledger.rows.length,
      balances: cashBalances(db),
      pages,
      page,
    };
  });
